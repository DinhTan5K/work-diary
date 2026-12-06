// Kaito App Entry Point
import { initAuth } from "./js/auth.js";
import { initSettings } from "./js/settings.js";
import { initUI } from "./js/ui.js";
import { initChatUI } from "./js/chat.js";
import { initWorkLogs } from "./js/workLogs.js";
import { initExcelCompare } from "./js/excelCompare.js";

document.addEventListener("DOMContentLoaded", () => {
  initAuth();
  initSettings();
  initUI();
  initChatUI();
  initWorkLogs();
  initExcelCompare();
});
