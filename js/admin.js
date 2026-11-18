// ============================================================
// KAITO ADMIN CORE CONTROLLER
// ============================================================
import { auth, db } from "../firebase.js";
import { 
  signInWithEmailAndPassword, 
  signOut, 
  onAuthStateChanged 
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { 
  collection, 
  getDocs, 
  doc, 
  updateDoc, 
  deleteDoc, 
  query, 
  where,
  writeBatch
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

// === BẢO MẬT & CONFIG ADMIN ===
const ADMIN_CONFIG = {
  SECRET_PIN: "180605",
  ALLOWED_EMAILS: ["admin@kaito.app", "tanv3660@gmail.com"],
  ALLOWED_USERNAMES: ["admin"]
};

// State
let allUsersData = [];
let allWorkLogsCache = [];
let scannedLogsToRescue = [];
let scannedScheduleToRescue = [];

// DOM Helpers
const $ = sel => document.querySelector(sel);
function showToast(msg, type = "success") {
  const container = $("#adminToastContainer");
  if (!container) return;
  const div = document.createElement("div");
  div.className = `admin-toast ${type}`;
  const icon = type === "success" ? "fa-circle-check" : "fa-triangle-exclamation";
  div.innerHTML = `<i class="fa-solid ${icon}"></i> <span>${msg}</span>`;
  container.appendChild(div);
  setTimeout(() => div.remove(), 3500);
}

const fmtMoney = n => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(n || 0);

// ============================================================
// 1. CƠ CHẾ NGỤY TRANG (FAKE 404 TRIGGER)
// ============================================================
let click404Count = 0;
let click404Timer = null;

const fake404Trigger = $("#triggerSecretAuth");
if (fake404Trigger) {
  fake404Trigger.onclick = () => {
    click404Count++;
    clearTimeout(click404Timer);
    click404Timer = setTimeout(() => { click404Count = 0; }, 1500);

    // Bấm 3 lần liên tiếp vào chữ 404 để mở cổng Admin bí mật
    if (click404Count >= 3) {
      click404Count = 0;
      handleOpenGate();
    }
  };
}

// Phím tắt bí mật: Ctrl + Shift + A
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey && e.shiftKey && (e.key === 'A' || e.key === 'a')) {
    e.preventDefault();
    handleOpenGate();
  }
});

function handleOpenGate() {
  if (auth.currentUser && isAuthorizedAdmin(auth.currentUser)) {
    // Nếu đã đăng nhập tài khoản admin, kiểm tra mã PIN
    if (sessionStorage.getItem("kaito_admin_pin_verified") === "true") {
      unlockDashboard();
    } else {
      $("#adminPinModal").classList.remove("hidden");
    }
  } else {
    // Chưa đăng nhập thì mở modal đăng nhập Admin
    $("#adminLoginModal").classList.remove("hidden");
  }
}

function isAuthorizedAdmin(user) {
  if (!user) return false;
  const email = (user.email || "").toLowerCase();
  const name = (user.displayName || "").toLowerCase();
  return ADMIN_CONFIG.ALLOWED_EMAILS.includes(email) || 
         ADMIN_CONFIG.ALLOWED_USERNAMES.includes(name) ||
         email.startsWith("admin@");
}

// ============================================================
// 2. AUTHENTICATION & PIN GATE
// ============================================================

// Nút Hủy đăng nhập
if ($("#btnCancelLogin")) {
  $("#btnCancelLogin").onclick = () => {
    $("#adminLoginModal").classList.add("hidden");
  };
}

// Xử lý đăng nhập Admin
const adminLoginForm = $("#adminLoginForm");
if (adminLoginForm) {
  adminLoginForm.onsubmit = async (e) => {
    e.preventDefault();
    let userInput = $("#inpAdminUser").value.trim().toLowerCase();
    const password = $("#inpAdminPass").value;

    let email = userInput;
    if (!email.includes("@")) {
      email = `${userInput}@kaito.app`;
    }

    try {
      $("#btnAdminLogin").disabled = true;
      $("#btnAdminLogin").innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Đang xác thực...`;

      const userCred = await signInWithEmailAndPassword(auth, email, password);
      
      if (!isAuthorizedAdmin(userCred.user)) {
        await signOut(auth);
        showToast("Từ chối truy cập: Tài khoản không có quyền Admin!", "error");
        $("#adminLoginModal").classList.add("hidden");
        return;
      }

      showToast("Xác thực Admin thành công!", "success");
      $("#adminLoginModal").classList.add("hidden");
      $("#adminPinModal").classList.remove("hidden");
      $("#inpAdminPin").value = "";
      $("#inpAdminPin").focus();

    } catch (err) {
      showToast("Lỗi đăng nhập: " + err.message, "error");
    } finally {
      $("#btnAdminLogin").disabled = false;
      $("#btnAdminLogin").innerHTML = `<i class="fa-solid fa-key"></i> Xác thực tài khoản`;
    }
  };
}

// Xử lý xác thực mã PIN cấp 2 (180605)
const adminPinForm = $("#adminPinForm");
if (adminPinForm) {
  adminPinForm.onsubmit = (e) => {
    e.preventDefault();
    const pin = $("#inpAdminPin").value.trim();
    if (pin === ADMIN_CONFIG.SECRET_PIN) {
      sessionStorage.setItem("kaito_admin_pin_verified", "true");
      showToast("Mở khóa hệ thống thành công!", "success");
      $("#adminPinModal").classList.add("hidden");
      unlockDashboard();
    } else {
      showToast("Mã PIN không chính xác!", "error");
      $("#inpAdminPin").value = "";
      $("#inpAdminPin").focus();
    }
  };
}

// Nút đăng xuất từ màn hình PIN
if ($("#btnLogoutFromPin")) {
  $("#btnLogoutFromPin").onclick = async () => {
    await signOut(auth);
    sessionStorage.removeItem("kaito_admin_pin_verified");
    $("#adminPinModal").classList.add("hidden");
    window.location.reload();
  };
}

// Đăng xuất từ Dashboard
if ($("#btnAdminLogout")) {
  $("#btnAdminLogout").onclick = async () => {
    await signOut(auth);
    sessionStorage.removeItem("kaito_admin_pin_verified");
    window.location.reload();
  };
}

// Khi tải trang: kiểm tra trạng thái Auth
onAuthStateChanged(auth, (user) => {
  if (user && isAuthorizedAdmin(user) && sessionStorage.getItem("kaito_admin_pin_verified") === "true") {
    unlockDashboard();
  }
});

function unlockDashboard() {
  document.title = "KAITO CORE | Admin Dashboard";
  $("#fake404Screen").classList.add("hidden");
  $("#adminDashboard").classList.remove("hidden");
  const userEmail = auth.currentUser.email || "Không có email";
  const userUid = auth.currentUser.uid;
  $("#lblAdminName").innerText = `${userEmail} (${userUid.substring(0, 8)}...)`;
  $("#lblAdminName").title = `UID: ${userUid} | Email: ${userEmail}`;
  loadDashboardData();
}

// ============================================================
// 3. TABS NAVIGATION
// ============================================================
document.querySelectorAll(".admin-tab-btn").forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll(".admin-tab-btn").forEach(b => b.classList.remove("active"));
    document.querySelectorAll(".tab-content").forEach(c => c.classList.remove("active"));
    btn.classList.add("active");
    const targetId = btn.getAttribute("data-tab");
    const targetEl = document.getElementById(targetId);
    if (targetEl) targetEl.classList.add("active");
  };
});

// Nút Làm mới
if ($("#btnRefreshData")) {
  $("#btnRefreshData").onclick = () => {
    loadDashboardData();
    showToast("Đã làm mới dữ liệu hệ thống!", "success");
  };
}

// ============================================================
// 4. LOAD DỮ LIỆU TỔNG QUAN & USERS
// ============================================================
async function loadDashboardData() {
  try {
    // 1. Tải toàn bộ Users
    const usersSnap = await getDocs(collection(db, "users"));
    allUsersData = usersSnap.docs.map(d => ({ uid: d.id, ...d.data() }));

    const now = new Date();
    const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    let totalMonthHours = 0;
    let totalMonthMoney = 0;

    allUsersData.forEach(u => {
      if (u.lastUpdatedMonth === currentMonthKey) {
        totalMonthHours += (u.totalHours || 0);
        totalMonthMoney += (u.totalMoney || 0);
      }
    });

    $("#statTotalUsers").innerText = allUsersData.length;
    $("#statMonthHours").innerHTML = `${totalMonthHours.toFixed(1)}<small style="font-size: 1rem;">h</small>`;
    $("#statMonthSalary").innerText = fmtMoney(totalMonthMoney);

    renderUsersTable(allUsersData);

    // 2. Tải tổng số Logs
    const logsSnap = await getDocs(collection(db, "work_logs"));
    allWorkLogsCache = logsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
    $("#statTotalLogs").innerText = logsSnap.size;

  } catch (err) {
    console.error(err);
    showToast("Lỗi tải dữ liệu: " + err.message, "error");
  }
}

function renderUsersTable(users) {
  const tbody = $("#tblUsersBody");
  if (!tbody) return;
  tbody.innerHTML = "";

  if (users.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--text-muted); padding: 24px;">Không tìm thấy thành viên nào.</td></tr>`;
    return;
  }

  // Sắp xếp theo giờ làm tháng này giảm dần
  const sorted = [...users].sort((a, b) => (b.totalHours || 0) - (a.totalHours || 0));

  sorted.forEach((u, idx) => {
    const tr = document.createElement("tr");
    const initial = (u.displayName || "U").charAt(0).toUpperCase();
    const lastActiveStr = u.lastActive ? new Date(u.lastActive).toLocaleString('vi-VN') : "Chưa có";
    const h = (u.totalHours || 0).toFixed(1);
    const m = fmtMoney(u.totalMoney || 0);

    tr.innerHTML = `
      <td>
        <div class="user-cell">
          <div class="user-avatar-mini">${initial}</div>
          <div>
            <div class="user-name">${u.displayName || "Ẩn danh"}</div>
            <span style="font-size: 0.75rem; color: var(--text-muted);">#${idx + 1} Bảng Xếp Hạng</span>
          </div>
        </div>
      </td>
      <td>
        <span class="user-uid-pill" title="Bấm để copy UID" style="cursor: pointer;" onclick="navigator.clipboard.writeText('${u.uid}'); alert('Đã copy UID: ${u.uid}');">
          ${u.uid} <i class="fa-regular fa-copy"></i>
        </span>
      </td>
      <td style="font-weight: 800; font-family: var(--font-mono); color: var(--accent-cyan);">${h}h</td>
      <td style="font-weight: 800; font-family: var(--font-mono); color: var(--accent-green);">${m}</td>
      <td style="font-size: 0.8rem; color: var(--text-muted);">${lastActiveStr}</td>
      <td>
        <div style="display: flex; gap: 6px;">
          <button class="btn-small" title="Đổi tên hiển thị" onclick="window.adminEditName('${u.uid}', '${(u.displayName || "").replace(/'/g, "\\'")}')">
            <i class="fa-solid fa-pen"></i>
          </button>
          <button class="btn-small" style="color: var(--accent-gold);" title="Reset giờ tháng này về 0" onclick="window.adminResetMonth('${u.uid}')">
            <i class="fa-solid fa-arrow-rotate-left"></i>
          </button>
          <button class="btn-small" style="color: var(--accent-red);" title="Xóa tài khoản & toàn bộ dữ liệu" onclick="window.adminDeleteUser('${u.uid}', '${(u.displayName || 'Người dùng').replace(/'/g, "\\'")}')">
            <i class="fa-solid fa-trash"></i>
          </button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

// Tìm kiếm User
const inpSearchUser = $("#inpSearchUser");
if (inpSearchUser) {
  inpSearchUser.oninput = () => {
    const kw = inpSearchUser.value.trim().toLowerCase();
    const filtered = allUsersData.filter(u => 
      (u.displayName || "").toLowerCase().includes(kw) || 
      (u.uid || "").toLowerCase().includes(kw)
    );
    renderUsersTable(filtered);
  };
}

// Xuất CSV danh sách User
const btnExportUsersCSV = $("#btnExportUsersCSV");
if (btnExportUsersCSV) {
  btnExportUsersCSV.onclick = () => {
    if (allUsersData.length === 0) return showToast("Không có dữ liệu để xuất!", "error");
    let csv = "\uFEFFUID,Tên hiển thị,Giờ làm tháng,Lương tháng,Lần cuối online\n";
    allUsersData.forEach(u => {
      const d = u.lastActive ? new Date(u.lastActive).toLocaleString('vi-VN').replace(/,/g, '') : "";
      csv += `"${u.uid}","${u.displayName || ''}","${u.totalHours || 0}","${u.totalMoney || 0}","${d}"\n`;
    });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kaito-users-${Date.now()}.csv`;
    a.click();
    showToast("Đã tải xuống file CSV!", "success");
  };
}

// Window actions cho User
window.adminEditName = async (uid, currentName) => {
  const newName = prompt("Nhập tên hiển thị mới cho user:", currentName);
  if (newName && newName.trim() && newName !== currentName) {
    try {
      await updateDoc(doc(db, "users", uid), { displayName: newName.trim() });
      showToast("Đã cập nhật tên thành công!", "success");
      loadDashboardData();
    } catch (e) {
      showToast("Lỗi: " + e.message, "error");
    }
  }
};

window.adminResetMonth = async (uid) => {
  if (confirm(`Chắc chắn muốn reset giờ làm và thu nhập tháng này của user này về 0?`)) {
    try {
      await updateDoc(doc(db, "users", uid), { totalHours: 0, totalMoney: 0 });
      showToast("Đã reset giờ tháng thành công!", "success");
      loadDashboardData();
    } catch (e) {
      showToast("Lỗi: " + e.message, "error");
    }
  }
};

window.adminDeleteUser = async (uid, displayName = "Người dùng") => {
  const pin = prompt(
    `🚨 CẢNH BÁO NGUY HIỂM: Bạn đang chuẩn bị XÓA VĨNH VIỄN toàn bộ:\n` +
    `1. Hồ sơ thành viên [${displayName}] khỏi Bảng Xếp Hạng\n` +
    `2. Toàn bộ các CA LÀM VIỆC trong Nhật Ký của UID này\n` +
    `3. Toàn bộ LỊCH TRÌNH & CHI TIÊU liên quan\n\n` +
    `Hành động này KHÔNG THỂ HOÀN TÁC!\n` +
    `Nhập mã PIN Admin để xác nhận xóa sạch:`
  );

  if (pin === null) return; // Người dùng bấm Hủy
  if (pin !== ADMIN_CONFIG.SECRET_PIN) {
    return showToast("Mã PIN không chính xác! Đã hủy lệnh xóa.", "error");
  }

  showToast(`Đang quét và xóa toàn bộ dữ liệu của [${displayName}]...`, "success");

  try {
    let deletedLogs = 0;
    let deletedSch = 0;

    // 1. Quét và xóa toàn bộ work_logs
    try {
      const qLogs = query(collection(db, "work_logs"), where("uid", "==", uid));
      const snapLogs = await getDocs(qLogs);
      for (let d of snapLogs.docs) {
        await deleteDoc(doc(db, "work_logs", d.id));
        deletedLogs++;
      }
    } catch (errLogs) {
      console.warn("Không xóa được work_logs:", errLogs);
    }

    // 2. Quét và xóa toàn bộ work_schedule
    try {
      const qSch = query(collection(db, "work_schedule"), where("uid", "==", uid));
      const snapSch = await getDocs(qSch);
      for (let d of snapSch.docs) {
        await deleteDoc(doc(db, "work_schedule", d.id));
        deletedSch++;
      }
    } catch (errSch) {
      console.warn("Không xóa được work_schedule:", errSch);
    }

    // 3. Xóa hồ sơ trong users
    await deleteDoc(doc(db, "users", uid));

    showToast(`Đã xóa sạch: Hồ sơ + ${deletedLogs} ca làm + ${deletedSch} chi tiêu!`, "success");
    loadDashboardData();

  } catch (e) {
    console.error("Lỗi xóa user:", e);
    showToast("Lỗi khi xóa: " + e.message, "error");
  }
};

// ============================================================
// 5. CÔNG CỤ CỨU HỘ & CHUYỂN ĐỔI UID
// ============================================================
const logTerm = $("#rescueTerminal");
function termLog(msg) {
  if (!logTerm) return;
  const time = new Date().toLocaleTimeString('vi-VN');
  logTerm.innerHTML += `\n[${time}] ${msg}`;
  logTerm.scrollTop = logTerm.scrollHeight;
}

const btnScanRescue = $("#btnScanRescue");
const btnExecuteRescue = $("#btnExecuteRescue");

if (btnScanRescue) {
  btnScanRescue.onclick = async () => {
    const oldUid = $("#inpRescueOldUid").value.trim();
    const newUid = $("#inpRescueNewUid").value.trim();

    if (!oldUid || !newUid) {
      return showToast("Vui lòng nhập cả UID cũ và UID mới!", "error");
    }
    if (oldUid === newUid) {
      return showToast("UID cũ và UID mới không được trùng nhau!", "error");
    }

    try {
      btnScanRescue.disabled = true;
      btnExecuteRescue.disabled = true;
      logTerm.innerHTML = "Đang quét dữ liệu Firestore...";
      termLog(`Bắt đầu quét dữ liệu cho UID cũ: [${oldUid}]...`);

      // Quét work_logs
      const qLogs = query(collection(db, "work_logs"), where("uid", "==", oldUid));
      const snapLogs = await getDocs(qLogs);
      scannedLogsToRescue = snapLogs.docs.map(d => ({ id: d.id, ...d.data() }));

      // Quét work_schedule
      const qSch = query(collection(db, "work_schedule"), where("uid", "==", oldUid));
      const snapSch = await getDocs(qSch);
      scannedScheduleToRescue = snapSch.docs.map(d => ({ id: d.id, ...d.data() }));

      termLog(`-> Tìm thấy ${scannedLogsToRescue.length} ca làm việc trong [work_logs].`);
      termLog(`-> Tìm thấy ${scannedScheduleToRescue.length} mục trong [work_schedule].`);

      const totalItems = scannedLogsToRescue.length + scannedScheduleToRescue.length;
      if (totalItems === 0) {
        termLog(`⚠️ Không có dữ liệu nào thuộc UID cũ này. Vui lòng kiểm tra lại UID!`);
        showToast("Không tìm thấy dữ liệu nào của UID cũ!", "error");
      } else {
        termLog(`✅ Sẵn sàng! Bấm nút "Bắt đầu chuyển dữ liệu" để di chuyển sang [${newUid}].`);
        btnExecuteRescue.disabled = false;
        showToast(`Tìm thấy tổng cộng ${totalItems} mục!`, "success");
      }
    } catch (e) {
      termLog(`❌ Lỗi khi quét: ${e.message}`);
      showToast("Lỗi quét data: " + e.message, "error");
    } finally {
      btnScanRescue.disabled = false;
    }
  };
}

if (btnExecuteRescue) {
  btnExecuteRescue.onclick = async () => {
    const oldUid = $("#inpRescueOldUid").value.trim();
    const newUid = $("#inpRescueNewUid").value.trim();
    const totalItems = scannedLogsToRescue.length + scannedScheduleToRescue.length;

    if (!confirm(`Xác nhận chuyển toàn bộ ${totalItems} mục từ UID [${oldUid}] sang [${newUid}]?`)) return;

    try {
      btnExecuteRescue.disabled = true;
      btnScanRescue.disabled = true;
      termLog(`🚀 Đang chuyển dữ liệu...`);

      let count = 0;
      // Chuyển work_logs theo lô
      for (let l of scannedLogsToRescue) {
        await updateDoc(doc(db, "work_logs", l.id), { uid: newUid });
        count++;
        if (count % 10 === 0 || count === totalItems) {
          termLog(`-> Đã chuyển ${count}/${totalItems} mục...`);
        }
      }

      // Chuyển work_schedule
      for (let s of scannedScheduleToRescue) {
        await updateDoc(doc(db, "work_schedule", s.id), { uid: newUid });
        count++;
        if (count % 10 === 0 || count === totalItems) {
          termLog(`-> Đã chuyển ${count}/${totalItems} mục...`);
        }
      }

      termLog(`🎉 HOÀN THÀNH: Đã cứu hộ thành công ${count} mục sang UID mới [${newUid}]!`);
      showToast(`Cứu hộ thành công ${count} mục!`, "success");
      scannedLogsToRescue = [];
      scannedScheduleToRescue = [];
      btnExecuteRescue.disabled = true;

    } catch (e) {
      termLog(`❌ Lỗi trong quá trình chuyển: ${e.message}`);
      showToast("Lỗi chuyển dữ liệu: " + e.message, "error");
    } finally {
      btnScanRescue.disabled = false;
    }
  };
}

// ============================================================
// 6. DỌN DẸP & LƯU TRỮ DATABASE
// ============================================================
const selYear = $("#selCleanupYear");
const selMonth = $("#selCleanupMonth");

if (selYear && selMonth) {
  const curY = new Date().getFullYear();
  for (let y = curY + 1; y >= curY - 2; y--) {
    const opt = document.createElement("option");
    opt.value = y; opt.innerText = `Năm ${y}`;
    if (y === curY) opt.selected = true;
    selYear.appendChild(opt);
  }

  for (let m = 1; m <= 12; m++) {
    const opt = document.createElement("option");
    opt.value = m; opt.innerText = `Tháng ${m}`;
    if (m === (new Date().getMonth() + 1)) opt.selected = true;
    selMonth.appendChild(opt);
  }
}

function filterLogsBySelectedMonth() {
  const y = parseInt(selYear.value);
  const m = parseInt(selMonth.value) - 1; // 0-based

  return allWorkLogsCache.filter(l => {
    if (!l.start) return false;
    const d = new Date(l.start);
    return d.getFullYear() === y && d.getMonth() === m;
  });
}

// Đếm ca làm việc tháng
if ($("#btnCountMonthLogs")) {
  $("#btnCountMonthLogs").onclick = () => {
    const list = filterLogsBySelectedMonth();
    $("#cleanupStatusTxt").innerText = `-> Có ${list.length} ca làm việc trong Tháng ${selMonth.value}/${selYear.value}.`;
  };
}

// Xuất CSV tháng
if ($("#btnExportMonthLogs")) {
  $("#btnExportMonthLogs").onclick = () => {
    const list = filterLogsBySelectedMonth();
    if (list.length === 0) return showToast("Không có ca nào trong tháng này để xuất!", "error");

    let csv = "\uFEFFID,UID,Bắt đầu,Kết thúc,Thời gian (h),Tiền lương,Ghi chú\n";
    list.forEach(l => {
      const s = new Date(l.start).toLocaleString('vi-VN').replace(/,/g, '');
      const e = new Date(l.end).toLocaleString('vi-VN').replace(/,/g, '');
      const h = ((l.duration || 0) / 3600000).toFixed(2);
      csv += `"${l.id}","${l.uid || ''}","${s}","${e}","${h}","${l.totalMoney || 0}","${(l.note || '').replace(/"/g, '""')}"\n`;
    });

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `work_logs_${selYear.value}_T${selMonth.value}.csv`;
    a.click();
    showToast(`Đã xuất CSV ${list.length} ca làm việc!`, "success");
  };
}

// Xóa ca làm việc tháng
if ($("#btnDeleteMonthLogs")) {
  $("#btnDeleteMonthLogs").onclick = async () => {
    const list = filterLogsBySelectedMonth();
    if (list.length === 0) return showToast("Không có ca nào trong tháng này để xóa!", "error");

    const pass = prompt(`CẢNH BÁO NGUY HIỂM: Bạn sắp XÓA VĨNH VIỄN ${list.length} ca làm việc của Tháng ${selMonth.value}/${selYear.value}!\nNhập lại mã PIN để xác nhận:`);
    if (pass !== ADMIN_CONFIG.SECRET_PIN) {
      return showToast("Mã PIN không đúng, hủy lệnh xóa!", "error");
    }

    try {
      $("#cleanupStatusTxt").innerText = `Đang xóa ${list.length} mục...`;
      let deleted = 0;
      for (let l of list) {
        await deleteDoc(doc(db, "work_logs", l.id));
        deleted++;
      }
      showToast(`Đã xóa thành công ${deleted} ca làm việc!`, "success");
      $("#cleanupStatusTxt").innerText = `Đã xóa xong ${deleted} ca làm việc khỏi Firestore.`;
      loadDashboardData();
    } catch (e) {
      showToast("Lỗi xóa: " + e.message, "error");
    }
  };
}
