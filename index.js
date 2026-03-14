import "dotenv/config";
import { Client, GatewayIntentBits } from "discord.js";
import axios from "axios";

/* ================= CONFIG ================= */

const WATCH_CHANNEL_ID = "1473351295250468894";
const WEBHOOK_URL = process.env.N8N_WEBHOOK_URL;
const DISCORD_TOKEN = process.env.DISCORD_TOKEN;
const DEBUG = process.env.DEBUG === "true";

/* ================ VALIDATION ============== */

if (!DISCORD_TOKEN) {
  console.error("❌ Missing DISCORD_TOKEN");
  process.exit(1);
}

if (!WEBHOOK_URL) {
  console.error("❌ Missing N8N_WEBHOOK_URL");
  process.exit(1);
}

/* ================= DISCORD ================= */

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
  ],
});

/* ============== DUPLICATE PREVENTION ============== */

const processedMessages = new Set();

/* ================= READY ================= */

client.once("ready", () => {
  console.log(`🤖 Logged in as ${client.user.tag}`);
});

/* ================= DEBUG ================= */

function logDebug(label, data) {
  if (!DEBUG) return;
  console.log(`🐛 DEBUG — ${label}`, data);
}

/* ================= HELPERS ================= */

/**
 * Resolve Discord mention (<@123>) to display name
 */
function resolveMention(value, message) {
  if (!value) return null;

  const mentionMatch = value.match(/<@!?(\d+)>/);
  if (mentionMatch) {
    const userId = mentionMatch[1];
    const member = message.guild.members.cache.get(userId);
    return (
      member?.displayName ||
      member?.user?.globalName ||
      member?.user?.username ||
      userId
    );
  }

  return value.replace(/^@/, "").trim();
}

/**
 * Parse message content
 */
function parseMessage(content, message) {
  // Trigger detection (text OR role OR user mention)
  const textTrigger = /(^|\s)@emailnotes(\s|$)/i.test(content);

  const roleTrigger = message.mentions.roles.some(
    role => role.name.toLowerCase() === "emailnotes"
  );

  const userTrigger = message.mentions.users.some(
    user => user.username.toLowerCase() === "emailnotes"
  );

  const hasTrigger = textTrigger || roleTrigger || userTrigger;

  // Client Name
  const clientMatch = content.match(/client\s*name\s*:\s*(.+)/i);
  const clientName = clientMatch ? clientMatch[1].trim() : null;

  // AM
  const amMatch = content.match(/am\s*:\s*(.+)/i);
  const amRaw = amMatch ? amMatch[1].trim() : null;
  const am = resolveMention(amRaw, message);

  // Notes (multi-line supported)
  const notesMatch = content.match(/notes\s*:\s*([\s\S]+)/i);
  const notes = notesMatch ? notesMatch[1].trim() : null;

  return { hasTrigger, clientName, am, notes };
}

/* ================= LISTENER ================= */

client.on("messageCreate", async (message) => {
  try {
    if (message.author.bot) return;
    if (message.channel.id !== WATCH_CHANNEL_ID) return;

    if (processedMessages.has(message.id)) return;
    processedMessages.add(message.id);

    const content = message.content;
    if (!content) return;

    logDebug("RAW MESSAGE", content);

    const parsed = parseMessage(content, message);

    logDebug("PARSED DATA", parsed);

    // Required validation
    if (!parsed.hasTrigger) {
      console.log("⚠️ Missing @emailnotes trigger");
      return;
    }

    if (!parsed.clientName || !parsed.notes) {
      console.log("⚠️ Missing Client Name or Notes");
      return;
    }

    const payload = {
      alertType: "CLIENT_FEEDBACK",
      clientName: parsed.clientName,
      am: parsed.am,
      notes: parsed.notes,

      discord: {
        guildName: message.guild?.name,
        channelId: message.channel.id,
        channelName: message.channel.name,
        author: message.author.username,
        authorId: message.author.id,
        createdAt: message.createdAt.toISOString(),
        messageId: message.id,
        messageUrl: `https://discord.com/channels/${message.guild.id}/${message.channel.id}/${message.id}`,
      },
    };

    logDebug("FINAL PAYLOAD", payload);

    await axios.post(WEBHOOK_URL, payload);

    console.log(`✅ Sent feedback for ${parsed.clientName}`);
  } catch (error) {
    console.error("❌ Failed to send webhook", {
      message: error.message,
      status: error.response?.status,
      data: error.response?.data,
    });
  }
});

/* ================= START ================= */

client.login(DISCORD_TOKEN);
