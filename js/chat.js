import { auth, db } from "../firebase.js";
import {
  addDoc,
  deleteDoc,
  doc,
  query,
  orderBy,
  limit,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { CHAT_COL } from "./store.js";
import { $, showToast } from "./utils.js";

const MAX_MESSAGES = 100;
const MAX_LENGTH = 500;
const GROUP_WINDOW_MS = 3 * 60 * 1000;
const SEEN_STORAGE_PREFIX = "kaito_chat_seen_";

let messages = [];
let unsubscribeChat = null;
let isSending = false;
let hasPermissionError = false;
let initialLoadDone = false;

const AVATAR_COLORS = [
  "#FF6B6B",
  "#4ECDC4",
  "#FFD166",
  "#06D6A0",
  "#4EA8DE",
  "#F78C6B",
  "#C77DFF",
  "#FF9F1C"
];

function getUserColor(uid = "") {
  let hash = 0;
  for (let i = 0; i < uid.length; i++) {
    hash = (hash * 31 + uid.charCodeAt(i)) | 0;
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function getSeenKey() {
  return auth.currentUser ? `${SEEN_STORAGE_PREFIX}${auth.currentUser.uid}` : null;
}

function getLastSeenAt() {
  const key = getSeenKey();
  if (!key) return Date.now();
  const saved = parseInt(localStorage.getItem(key), 10);
  return Number.isFinite(saved) ? saved : 0;
}

function markChatAsSeen() {
  const key = getSeenKey();
  if (!key) return;
  const latestTs = messages.length > 0 ? (messages[messages.length - 1].createdAt || 0) : Date.now();
  localStorage.setItem(key, String(Math.max(Date.now(), latestTs)));
  updateUnreadBadge();
}

function isChatTabActive() {
  const tab = $("#tab-chat");
  return Boolean(tab && tab.classList.contains("active"));
}

function updateUnreadBadge() {
  const badge = $("#chatUnreadBadge");
  if (!badge) return;

  if (!auth.currentUser || isChatTabActive()) {
    badge.classList.add("hidden");
    badge.textContent = "";
    return;
  }

  const lastSeen = getLastSeenAt();
  const unreadCount = messages.filter(
    (m) => m.uid !== auth.currentUser.uid && (m.createdAt || 0) > lastSeen
  ).length;

  if (unreadCount > 0) {
    badge.textContent = unreadCount > 99 ? "99+" : String(unreadCount);
    badge.classList.remove("hidden");
  } else {
    badge.classList.add("hidden");
    badge.textContent = "";
  }
}

function formatTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  return d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
}

function getDateKey(ts) {
  const d = new Date(ts || Date.now());
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function formatDateLabel(ts) {
  const d = new Date(ts || Date.now());
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);

  if (getDateKey(d.getTime()) === getDateKey(today.getTime())) return "Hôm nay";
  if (getDateKey(d.getTime()) === getDateKey(yesterday.getTime())) return "Hôm qua";

  return d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function scrollToBottom(force = false) {
  const list = $("#chatMessagesList");
  if (!list) return;
  const distanceFromBottom = list.scrollHeight - list.scrollTop - list.clientHeight;
  if (force || distanceFromBottom < 120) {
    requestAnimationFrame(() => {
      list.scrollTop = list.scrollHeight;
    });
  }
}

function createDateDivider(label) {
  const div = document.createElement("div");
  div.className = "chat-date-divider";
  const span = document.createElement("span");
  span.textContent = label;
  div.appendChild(span);
  return div;
}

function createMessageRow(msg, showSenderHeader) {
  const currentUid = auth.currentUser ? auth.currentUser.uid : "";
  const isMe = msg.uid === currentUid;

  const row = document.createElement("div");
  row.className = `chat-msg-row ${isMe ? "me" : "other"}`;

  if (!isMe && showSenderHeader) {
    const avatar = document.createElement("div");
    avatar.className = "chat-avatar";
    const initial = (msg.senderName || "?").trim().charAt(0).toUpperCase() || "?";
    avatar.textContent = initial;
    avatar.style.backgroundColor = getUserColor(msg.uid);
    row.appendChild(avatar);
  } else if (!isMe) {
    const spacer = document.createElement("div");
    spacer.className = "chat-avatar-spacer";
    row.appendChild(spacer);
  }

  const col = document.createElement("div");
  col.className = "chat-msg-col";

  if (!isMe && showSenderHeader) {
    const sender = document.createElement("div");
    sender.className = "chat-sender-name";
    sender.textContent = msg.senderName || "Ẩn danh";
    col.appendChild(sender);
  }

  const bubbleWrap = document.createElement("div");
  bubbleWrap.className = "chat-bubble-wrap";

  if (isMe) {
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "chat-del-btn";
    delBtn.title = "Xóa tin nhắn";
    delBtn.innerHTML = '<i class="fa-solid fa-trash"></i>';
    delBtn.onclick = (e) => {
      e.stopPropagation();
      deleteChatMessage(msg.id);
    };
    bubbleWrap.appendChild(delBtn);
  }

  const bubble = document.createElement("div");
  bubble.className = "chat-bubble";

  if (isMe) {
    bubble.onclick = () => {
      const wasOpen = row.classList.contains("show-actions");
      document.querySelectorAll(".chat-msg-row.me.show-actions").forEach((el) => {
        el.classList.remove("show-actions");
      });
      if (!wasOpen) row.classList.add("show-actions");
    };
  }

  const textEl = document.createElement("div");
  textEl.className = "chat-text";
  textEl.textContent = msg.text || "";

  const timeEl = document.createElement("span");
  timeEl.className = "chat-time";
  timeEl.textContent = formatTime(msg.createdAt);

  bubble.appendChild(textEl);
  bubble.appendChild(timeEl);
  bubbleWrap.appendChild(bubble);
  col.appendChild(bubbleWrap);
  row.appendChild(col);

  return row;
}

function renderChatUI(forceScroll = false) {
  const list = $("#chatMessagesList");
  const countEl = $("#chatMessageCount");
  if (!list) return;

  if (countEl) {
    countEl.textContent = `${messages.length} tin gần nhất`;
  }

  const wasNearBottom = (list.scrollHeight - list.scrollTop - list.clientHeight) < 120;
  list.innerHTML = "";

  if (hasPermissionError) {
    const errBox = document.createElement("div");
    errBox.className = "chat-empty-state";
    errBox.innerHTML = `
      <span class="empty-icon"><i class="fa-solid fa-lock"></i></span>
      <p>Chưa mở quyền Firestore cho Phòng Chat</p>
      <small>Vào Firebase Console → Firestore Rules để cấp quyền đọc/ghi cho collection <code>chat_messages</code>.</small>
    `;
    list.appendChild(errBox);
    return;
  }

  if (!initialLoadDone) {
    const loadingBox = document.createElement("div");
    loadingBox.className = "chat-empty-state";
    loadingBox.innerHTML = `
      <span class="empty-icon"><i class="fa-solid fa-spinner fa-spin"></i></span>
      <p>Đang tải tin nhắn...</p>
    `;
    list.appendChild(loadingBox);
    return;
  }

  if (messages.length === 0) {
    const emptyBox = document.createElement("div");
    emptyBox.className = "chat-empty-state";
    emptyBox.innerHTML = `
      <span class="empty-icon"><i class="fa-solid fa-comments"></i></span>
      <p>Phòng chat đang trống</p>
      <small>Nhắn mở bát chào anh em đi bro!</small>
    `;
    list.appendChild(emptyBox);
    return;
  }

  const fragment = document.createDocumentFragment();
  let lastDateKey = "";
  let prevMsg = null;

  messages.forEach((msg) => {
    const dateKey = getDateKey(msg.createdAt);
    if (dateKey !== lastDateKey) {
      fragment.appendChild(createDateDivider(formatDateLabel(msg.createdAt)));
      lastDateKey = dateKey;
      prevMsg = null;
    }

    const isGrouped =
      prevMsg &&
      prevMsg.uid === msg.uid &&
      Math.abs((msg.createdAt || 0) - (prevMsg.createdAt || 0)) <= GROUP_WINDOW_MS;

    fragment.appendChild(createMessageRow(msg, !isGrouped));
    prevMsg = msg;
  });

  list.appendChild(fragment);
  scrollToBottom(forceScroll || wasNearBottom);
}

async function deleteChatMessage(id) {
  if (!id) return;
  if (await window.showConfirm("Xóa tin nhắn này?")) {
    try {
      await deleteDoc(doc(db, "chat_messages", id));
      showToast("Đã xóa tin nhắn!", "success");
    } catch (err) {
      console.error("Lỗi xóa tin nhắn:", err);
      showToast("Không xóa được tin nhắn!", "error");
    }
  }
}

async function sendMessage() {
  if (isSending) return;
  const user = auth.currentUser;
  const input = $("#inpChatMessage");
  const sendBtn = $("#btnSendChat");
  if (!user || !input) return;

  const text = input.value.trim();
  if (!text) return;
  if (text.length > MAX_LENGTH) {
    showToast(`Tin nhắn tối đa ${MAX_LENGTH} ký tự nha bro!`, "error");
    return;
  }

  const senderName = user.displayName || (user.email ? user.email.split("@")[0] : "Ẩn danh");

  isSending = true;
  if (sendBtn) sendBtn.disabled = true;

  try {
    await addDoc(CHAT_COL, {
      uid: user.uid,
      senderName,
      text,
      createdAt: Date.now()
    });
    input.value = "";
    autoResizeInput(input);
    markChatAsSeen();
    scrollToBottom(true);
  } catch (err) {
    console.error("Lỗi gửi tin nhắn:", err);
    if (err.code === "permission-denied") {
      showToast("Chưa mở quyền chat trên Firestore Rules!", "error");
    } else {
      showToast("Gửi tin nhắn thất bại!", "error");
    }
  } finally {
    isSending = false;
    if (sendBtn) sendBtn.disabled = false;
    input.focus();
  }
}

function autoResizeInput(el) {
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${Math.min(el.scrollHeight, 110)}px`;
}

export function startChatListener() {
  if (!auth.currentUser || unsubscribeChat) return;

  hasPermissionError = false;
  initialLoadDone = false;
  renderChatUI();

  const q = query(CHAT_COL, orderBy("createdAt", "desc"), limit(MAX_MESSAGES));
  unsubscribeChat = onSnapshot(
    q,
    (snap) => {
      hasPermissionError = false;
      initialLoadDone = true;
      messages = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

      renderChatUI(!isChatTabActive());
      if (isChatTabActive()) {
        markChatAsSeen();
      } else {
        updateUnreadBadge();
      }
    },
    (err) => {
      console.error("Chat listener error:", err);
      initialLoadDone = true;
      if (err.code === "permission-denied") {
        hasPermissionError = true;
      }
      renderChatUI();
    }
  );
}

export function stopChatListener() {
  if (unsubscribeChat) {
    unsubscribeChat();
    unsubscribeChat = null;
  }
  onChatTabClose();
  messages = [];
  initialLoadDone = false;
  hasPermissionError = false;
  updateUnreadBadge();
}

function syncViewportHeight() {
  const vv = window.visualViewport;
  const h = vv ? vv.height : window.innerHeight;
  document.documentElement.style.setProperty("--chat-vh", `${h}px`);

  const isKeyboardOpen = Boolean(vv && window.innerHeight - vv.height > 120);
  document.documentElement.classList.toggle("chat-keyboard-open", isKeyboardOpen);

  if (isKeyboardOpen) {
    window.scrollTo(0, 0);
    scrollToBottom(true);
  }
}

export function onChatTabOpen() {
  document.documentElement.classList.add("chat-mode");
  const mainApp = $("#mainApp");
  if (mainApp) mainApp.classList.add("chat-active");
  syncViewportHeight();
  markChatAsSeen();
  scrollToBottom(true);
}

export function onChatTabClose() {
  document.documentElement.classList.remove("chat-mode", "chat-keyboard-open");
  document.documentElement.style.removeProperty("--chat-vh");
  const mainApp = $("#mainApp");
  if (mainApp) mainApp.classList.remove("chat-active");
}

export function initChatUI() {
  const input = $("#inpChatMessage");
  const sendBtn = $("#btnSendChat");

  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", () => {
      if (isChatTabActive()) syncViewportHeight();
    });
    window.visualViewport.addEventListener("scroll", () => {
      if (isChatTabActive()) window.scrollTo(0, 0);
    });
  }

  if (input) {
    input.addEventListener("input", () => autoResizeInput(input));
    input.addEventListener("focus", () => {
      if (isChatTabActive()) {
        setTimeout(() => {
          syncViewportHeight();
          scrollToBottom(true);
        }, 120);
      }
    });
    input.addEventListener("blur", () => {
      setTimeout(() => {
        if (isChatTabActive()) syncViewportHeight();
      }, 120);
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
      }
    });
  }

  if (sendBtn) {
    sendBtn.onclick = () => sendMessage();
  }
}
