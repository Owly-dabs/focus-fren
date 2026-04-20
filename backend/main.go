package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	tgbotapi "github.com/go-telegram-bot-api/telegram-bot-api/v5"
)

type Session struct {
	ID            string
	Domain        string
	BuddyChatID   int64
	TimerMinutes  int
	Approved      bool
	Denied        bool
	CreatedAt     time.Time
	ApprovalMsgID int
}

var (
	// username (lowercase, no @) → Telegram chat ID
	buddies = make(map[string]int64)

	sessions = make(map[string]*Session)
	mu       sync.Mutex
	bot      *tgbotapi.BotAPI
)

func corsMiddleware(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		log.Printf("[HTTP] %s %s", r.Method, r.URL)
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next(w, r)
	}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

// GET /buddy/lookup?username=xxx
// Returns whether a buddy has registered with the bot.
func handleBuddyLookup(w http.ResponseWriter, r *http.Request) {
	username := strings.ToLower(strings.TrimPrefix(r.URL.Query().Get("username"), "@"))
	if username == "" {
		http.Error(w, "missing username", http.StatusBadRequest)
		return
	}

	mu.Lock()
	_, found := buddies[username]
	mu.Unlock()

	log.Printf("[buddy/lookup] username=%q found=%v", username, found)
	writeJSON(w, http.StatusOK, map[string]bool{"found": found})
}

// POST /session/start
// Notifies buddy that user has started a social media session.
func handleSessionStart(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var body struct {
		SessionID    string `json:"sessionId"`
		Domain       string `json:"domain"`
		BuddyUsername string `json:"buddyUsername"`
		TimerMinutes int    `json:"timerMinutes"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, "invalid body", http.StatusBadRequest)
		return
	}

	username := strings.ToLower(strings.TrimPrefix(body.BuddyUsername, "@"))
	log.Printf("[session/start] sessionId=%q domain=%q buddyUsername=%q timerMinutes=%d",
		body.SessionID, body.Domain, username, body.TimerMinutes)

	mu.Lock()
	chatID, ok := buddies[username]
	if ok {
		sessions[body.SessionID] = &Session{
			ID:           body.SessionID,
			Domain:       body.Domain,
			BuddyChatID:  chatID,
			TimerMinutes: body.TimerMinutes,
			CreatedAt:    time.Now(),
		}
	}
	mu.Unlock()

	if !ok {
		log.Printf("[session/start] ERROR buddy @%q not registered — message not sent", username)
		http.Error(w, "buddy not registered", http.StatusNotFound)
		return
	}

	log.Printf("[session/start] buddy @%s found (chatID=%d), sending Telegram notification", username, chatID)
	msg := tgbotapi.NewMessage(chatID, fmt.Sprintf(
		"📱 Your buddy just started using *%s* for %d minutes.",
		body.Domain, body.TimerMinutes,
	))
	msg.ParseMode = "Markdown"
	if _, err := bot.Send(msg); err != nil {
		log.Printf("[session/start] ERROR sending Telegram message: %v", err)
		http.Error(w, "failed to send telegram message", http.StatusInternalServerError)
		return
	}
	log.Printf("[session/start] Telegram notification sent to @%s", username)

	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// POST /session/request-approval
// Sends an approval request to the buddy via Telegram inline buttons.
func handleRequestApproval(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var body struct {
		SessionID    string `json:"sessionId"`
		Domain       string `json:"domain"`
		BuddyUsername string `json:"buddyUsername"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, "invalid body", http.StatusBadRequest)
		return
	}

	log.Printf("[session/request-approval] sessionId=%q domain=%q buddyUsername=%q",
		body.SessionID, body.Domain, body.BuddyUsername)

	mu.Lock()
	session, ok := sessions[body.SessionID]
	mu.Unlock()
	if !ok {
		log.Printf("[session/request-approval] ERROR session %q not found", body.SessionID)
		http.Error(w, "session not found", http.StatusNotFound)
		return
	}

	keyboard := tgbotapi.NewInlineKeyboardMarkup(
		tgbotapi.NewInlineKeyboardRow(
			tgbotapi.NewInlineKeyboardButtonData("✅ Approve", "approve:"+body.SessionID),
			tgbotapi.NewInlineKeyboardButtonData("❌ Deny", "deny:"+body.SessionID),
		),
	)
	msg := tgbotapi.NewMessage(session.BuddyChatID, fmt.Sprintf(
		"⏰ Your buddy's timer on *%s* has expired.\nDo you approve continued use?",
		session.Domain,
	))
	msg.ParseMode = "Markdown"
	msg.ReplyMarkup = keyboard

	log.Printf("[session/request-approval] sending approval request to chatID=%d", session.BuddyChatID)
	sent, err := bot.Send(msg)
	if err != nil {
		log.Printf("[session/request-approval] ERROR sending Telegram message: %v", err)
		http.Error(w, "failed to send telegram message", http.StatusInternalServerError)
		return
	}
	log.Printf("[session/request-approval] approval request sent (msgID=%d)", sent.MessageID)

	mu.Lock()
	session.ApprovalMsgID = sent.MessageID
	mu.Unlock()

	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// GET /session/approval-status?sessionId=xxx
func handleApprovalStatus(w http.ResponseWriter, r *http.Request) {
	sessionID := r.URL.Query().Get("sessionId")
	if sessionID == "" {
		http.Error(w, "missing sessionId", http.StatusBadRequest)
		return
	}

	mu.Lock()
	session, ok := sessions[sessionID]
	mu.Unlock()

	if !ok {
		log.Printf("[session/approval-status] session %q not found, returning pending", sessionID)
		writeJSON(w, http.StatusOK, map[string]bool{"approved": false, "denied": false})
		return
	}

	log.Printf("[session/approval-status] sessionId=%q approved=%v denied=%v",
		sessionID, session.Approved, session.Denied)
	writeJSON(w, http.StatusOK, map[string]bool{
		"approved": session.Approved,
		"denied":   session.Denied,
	})
}

func startTelegramBot() {
	u := tgbotapi.NewUpdate(0)
	u.Timeout = 60
	updates := bot.GetUpdatesChan(u)

	for update := range updates {
		// Handle /start command: register the buddy
		if update.Message != nil && update.Message.IsCommand() && update.Message.Command() == "start" {
			username := strings.ToLower(update.Message.From.UserName)
			chatID := update.Message.Chat.ID

			if username == "" {
				reply := tgbotapi.NewMessage(chatID,
					"⚠️ Your Telegram account needs a username set before you can be registered as an accountability buddy.")
				bot.Send(reply)
				continue
			}

			mu.Lock()
			buddies[username] = chatID
			mu.Unlock()

			log.Printf("Registered buddy: @%s (chatID: %d)", username, chatID)
			reply := tgbotapi.NewMessage(chatID, fmt.Sprintf(
				"✅ You're registered as an accountability buddy!\nYour username *@%s* has been saved.\n\nYour buddy can now add you in the extension.", username,
			))
			reply.ParseMode = "Markdown"
			bot.Send(reply)
			continue
		}

		// Handle approve/deny button presses
		if update.CallbackQuery == nil {
			continue
		}

		query := update.CallbackQuery
		data := query.Data

		var action, sessionID string
		if strings.HasPrefix(data, "approve:") {
			action, sessionID = "approve", data[len("approve:"):]
		} else if strings.HasPrefix(data, "deny:") {
			action, sessionID = "deny", data[len("deny:"):]
		} else {
			continue
		}

		mu.Lock()
		session, ok := sessions[sessionID]
		if ok {
			if action == "approve" {
				session.Approved = true
			} else {
				session.Denied = true
			}
		}
		mu.Unlock()

		bot.Send(tgbotapi.NewCallback(query.ID, ""))

		if !ok {
			log.Printf("[bot] callback for unknown sessionId=%q, ignoring", sessionID)
			continue
		}

		log.Printf("[bot] buddy action=%q for sessionId=%q domain=%q", action, sessionID, session.Domain)
		var editText string
		if action == "approve" {
			editText = fmt.Sprintf("✅ You approved continued use of *%s*.", session.Domain)
		} else {
			editText = fmt.Sprintf("❌ You denied continued use of *%s*.", session.Domain)
		}
		edit := tgbotapi.NewEditMessageText(session.BuddyChatID, session.ApprovalMsgID, editText)
		edit.ParseMode = "Markdown"
		if _, err := bot.Send(edit); err != nil {
			log.Printf("[bot] ERROR editing approval message: %v", err)
		}
	}
}

func main() {
	token := os.Getenv("TELEGRAM_BOT_TOKEN")
	if token == "" {
		log.Fatal("TELEGRAM_BOT_TOKEN environment variable not set")
	}

	var err error
	bot, err = tgbotapi.NewBotAPI(token)
	if err != nil {
		log.Fatalf("failed to create bot: %v", err)
	}
	log.Printf("Telegram bot authorized as @%s", bot.Self.UserName)

	go startTelegramBot()

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	http.HandleFunc("/buddy/lookup", corsMiddleware(handleBuddyLookup))
	http.HandleFunc("/session/start", corsMiddleware(handleSessionStart))
	http.HandleFunc("/session/request-approval", corsMiddleware(handleRequestApproval))
	http.HandleFunc("/session/approval-status", corsMiddleware(handleApprovalStatus))

	log.Printf("Backend listening on :%s", port)
	log.Fatal(http.ListenAndServe(":"+port, nil))
}
