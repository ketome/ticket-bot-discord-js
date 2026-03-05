# 🎫 Discord Ticket Bot

A fully featured Discord ticket bot built with **discord.js v14**, supporting slash commands, interactive buttons, embeds, and modals.

---

## ✨ Features

- **10 Slash Commands** for complete ticket management
- **Interactive Buttons** (close, claim, transcript, priority)
- **Rich Embeds** for all responses
- **Modal forms** for opening tickets from the panel
- **Priority system** (High / Medium / Low)
- **Ticket panel** with a one-click open button
- **Auto category** creation for ticket channels
- **Member add/remove** from tickets
- **Transcript** of the last 100 messages

---

## 📋 Commands

| Command | Description |
|---|---|
| `/ticket <reason>` | Open a new support ticket |
| `/close [reason]` | Close the current ticket |
| `/add <member>` | Add a member to the ticket |
| `/remove <member>` | Remove a member from the ticket |
| `/claim` | Claim the ticket (staff) |
| `/unclaim` | Unclaim the ticket |
| `/rename <name>` | Rename the ticket channel |
| `/priority <level>` | Set ticket priority (High/Medium/Low) |
| `/ticketinfo` | View ticket details |
| `/panel [title]` | Send the ticket panel (admin only) |

---

## 🚀 Setup

### 1. Clone & Install

```bash
git clone <your-repo>
cd discord-ticket-bot
npm install
```

### 2. Configure Environment

```bash
cp .env.example .env
```

Edit `.env` and fill in:
- `BOT_TOKEN` — from [Discord Developer Portal](https://discord.com/developers/applications)
- `CLIENT_ID` — your bot's application ID

### 3. Enable Intents

In the [Developer Portal](https://discord.com/developers/applications):
- Go to your app → **Bot**
- Enable **Server Members Intent** and **Message Content Intent**

### 4. Invite the Bot

Use this URL (replace `CLIENT_ID`):
```
https://discord.com/api/oauth2/authorize?client_id=CLIENT_ID&permissions=8&scope=bot%20applications.commands
```

### 5. Run the Bot

```bash
npm start
```

---

## 🎛️ How to Use

1. Run `/panel` in any channel to post the ticket panel
2. Users click **📩 Open a Ticket**, fill in the reason modal
3. A private channel is created with action buttons
4. Staff can **claim**, set **priority**, add/remove **members**
5. Close with the button or `/close`, then **reopen** or **delete**

---

## 📁 Project Structure

```
discord-ticket-bot/
├── index.js          # Main bot file
├── package.json
├── .env.example
└── README.md
```

---

## ⚠️ Notes

- Tickets are stored **in-memory** — they reset on bot restart. For production, integrate a database like **MongoDB** or **SQLite**.
- Make sure the bot has `Manage Channels`, `Manage Roles`, and `View Channels` permissions.
