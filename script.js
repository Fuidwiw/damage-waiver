const API_URL = "https://api.ozarkroadside.com";
const TOWBOOK_PULL_DISABLED = false;

const loginScreen = document.getElementById("loginScreen");
const appScreen = document.getElementById("appScreen");
const loginForm = document.getElementById("loginForm");
const usernameInput = document.getElementById("towbookUsername");
const loginBtn = document.getElementById("loginBtn");
const logoutBtn = document.getElementById("logoutBtn");
const loginMessage = document.getElementById("loginMessage");
const authStatusText = document.getElementById("authStatusText");
const sessionExpiryText = document.getElementById("sessionExpiryText");

const waiverForm = document.getElementById("waiverForm");
const captureArea = document.getElementById("captureArea");
const saveBtn = document.getElementById("saveBtn");
const resetBtn = document.getElementById("resetBtn");
const uploadReceipt = document.getElementById("uploadReceipt");

const jobNumberInput = document.getElementById("jobNumber");
const jobNumberDisplay = document.getElementById("jobNumberDisplay");
const poDisplay = document.getElementById("poDisplay");
const pullBtn = document.getElementById("pullTowbookBtn");
const jobType = document.getElementById("jobType");

let currentTowbookCallId = "";

const generalReleaseInitials = document.getElementById("generalReleaseInitials");
const lockoutInitials = document.getElementById("lockoutInitials");
const tireInitials = document.getElementById("tireInitials");
const fuelInitials = document.getElementById("fuelInitials");
const jumpInitials = document.getElementById("jumpInitials");
const outOfScopeInitials = document.getElementById("outOfScopeInitials");

const initialsFields = [
  generalReleaseInitials,
  lockoutInitials,
  tireInitials,
  fuelInitials,
  jumpInitials,
  outOfScopeInitials
];

const sections = {
  lockout: document.getElementById("lockoutSection"),
  tire: document.getElementById("tireSection"),
  fuel: document.getElementById("fuelSection"),
  jump: document.getElementById("jumpSection"),
  outofscope: document.getElementById("outofscopeSection")
};

const notesField = document.getElementById("notes");
const declinedToSignOverride = document.getElementById("declinedToSignOverride");
const declinedSignMarker = document.getElementById("declinedSignMarker");
const verificationSection = document.getElementById("verificationSection");
const idVerifiedCheckbox = document.getElementById("idVerified");
const customerIdPhotoInput = document.getElementById("customerIdPhoto");

const signatureCanvas = document.getElementById("signaturePad");
const clearSignatureBtn = document.getElementById("clearSignatureBtn");

let sigCtx;
let drawing = false;
let hasSignature = false;

/*
 * Upload package stays in browser memory while the page remains open.
 *
 * If:
 *   ID succeeds
 *   Part 1 succeeds
 *   Part 2 fails
 *
 * pressing Upload Form again retries ONLY Part 2.
 *
 * The ID photo is never stored in localStorage/sessionStorage.
 */
let pendingUploadPackage = null;

function newUploadProgress() {
  return {
    idUploaded: false,
    part1Uploaded: false,
    part2Uploaded: false
  };
}

// ==================== AUTH ====================

function setLoginMessage(message, type = "") {
  loginMessage.textContent = message || "";
  loginMessage.className = `login-message ${type}`.trim();
}

function formatDateTime(value) {
  if (!value) return "";

  try {
    return new Date(value).toLocaleString();
  } catch (e) {
    return value;
  }
}

function showLoginScreen() {
  loginScreen.classList.remove("hidden");
  appScreen.classList.add("hidden");
  authStatusText.textContent = "Not logged in";
  sessionExpiryText.textContent = "";
}

function showAppScreen(username, expiresAt) {
  loginScreen.classList.add("hidden");
  appScreen.classList.remove("hidden");

  authStatusText.textContent = `Logged in as: ${username}`;
  sessionExpiryText.textContent =
    `Session expires: ${formatDateTime(expiresAt)}`;

  setTimeout(() => {
    ensureSignaturePadReady();
  }, 0);
}

async function checkAuthStatus() {
  try {
    const res = await fetch(`${API_URL}/auth/status`, {
      credentials: "include"
    });

    if (!res.ok) {
      showLoginScreen();
      return;
    }

    const data = await res.json();

    if (data.authenticated) {
      showAppScreen(data.username, data.expires_at);
    } else {
      showLoginScreen();
    }
  } catch (err) {
    console.error(err);

    showLoginScreen();
    setLoginMessage("Could not reach the backend.", "error");
  }
}

async function loginTowbookUser(username) {
  const res = await fetch(`${API_URL}/auth/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    credentials: "include",
    body: JSON.stringify({ username })
  });

  const raw = await res.text();
  let data = {};

  try {
    data = raw ? JSON.parse(raw) : {};
  } catch (e) {
    data = {
      error: raw || `Login failed (${res.status})`
    };
  }

  if (!res.ok) {
    throw data;
  }

  return data;
}

async function logoutTowbookUser() {
  await fetch(`${API_URL}/auth/logout`, {
    method: "POST",
    credentials: "include"
  });
}

loginForm.addEventListener("submit", async e => {
  e.preventDefault();

  const username = usernameInput.value.trim();

  if (!username) {
    setLoginMessage("Please enter your Towbook username.", "error");
    usernameInput.focus();
    return;
  }

  loginBtn.disabled = true;
  loginBtn.textContent = "Checking Towbook user...";
  setLoginMessage("");

  try {
    const data = await loginTowbookUser(username);

    showAppScreen(data.username, data.expires_at);
    setLoginMessage("");
    usernameInput.value = "";
  } catch (err) {
    console.error(err);

    if (err.locked_until) {
      setLoginMessage(
        `That username is locked until ${formatDateTime(err.locked_until)}.`,
        "error"
      );
    } else if (typeof err.remaining_attempts === "number") {
      setLoginMessage(
        `${err.error} Remaining attempts: ${err.remaining_attempts}.`,
        "error"
      );
    } else {
      setLoginMessage(
        err.error || "Login failed.",
        "error"
      );
    }
  } finally {
    loginBtn.disabled = false;
    loginBtn.textContent = "Log In";
  }
});

logoutBtn.addEventListener("click", async () => {
  try {
    await logoutTowbookUser();
  } catch (err) {
    console.error(err);
  }

  clearPendingUpload();

  showLoginScreen();
  setLoginMessage(
    "You have been logged out.",
    "success"
  );
});

// ==================== DISPLAY HELPERS ====================

function updateJobNumberDisplay() {
  const value = jobNumberInput.value.trim();

  jobNumberDisplay.textContent =
    value || "ENTER JOB NUMBER";
}

function updatePoDisplay(value = "") {
  poDisplay.textContent =
    value || "NOT LOADED";
}

// ==================== SECTION CONTROL ====================

function updateSections() {
  Object.values(sections).forEach(section => {
    if (section) {
      section.classList.add("hidden");
    }
  });

  const selected = jobType.value;

  if (sections[selected]) {
    sections[selected].classList.remove("hidden");
  }

  const mileageInput =
    document.getElementById("mileage");

  mileageInput.required =
    selected === "tire";

  if (lockoutInitials) {
    lockoutInitials.required =
      selected === "lockout";
  }

  if (tireInitials) {
    tireInitials.required =
      selected === "tire";
  }

  if (fuelInitials) {
    fuelInitials.required =
      selected === "fuel";
  }

  if (jumpInitials) {
    jumpInitials.required =
      selected === "jump";
  }

  if (outOfScopeInitials) {
    outOfScopeInitials.required =
      selected === "outofscope";
  }
}

// ==================== DATE ====================

function setTodayDate() {
  const today =
    new Date().toISOString().split("T")[0];

  document.getElementById("serviceDate").value =
    today;

  document.getElementById("finalInspectionDate").value =
    today;
}

// ==================== UPLOAD STATE ====================

function clearPendingUpload() {
  pendingUploadPackage = null;

  saveBtn.disabled = false;
  saveBtn.textContent = "Upload Form";
}

function updateRetryButton() {
  saveBtn.disabled = false;
  saveBtn.textContent = pendingUploadPackage
    ? "Retry Sending Waiver"
    : "Upload Form";
}

function createSubmissionId() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID();
  }

  return `waiver_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

function hideUploadReceipt() {
  if (!uploadReceipt) return;
  uploadReceipt.classList.add("hidden");
  uploadReceipt.innerHTML = "";
}

function showUploadReceipt(data) {
  if (!uploadReceipt) return;

  const submissionId = data && data.submission_id
    ? data.submission_id
    : "received";

  uploadReceipt.innerHTML = `
    <strong>✓ Waiver received by server.</strong><br>
    You may close this page or start the next job. The server will continue uploading both waiver pages and the ID verification evidence automatically.<br>
    <small>Submission: ${submissionId}</small>
  `;

  uploadReceipt.classList.remove("hidden");
}

// ==================== RESET ====================

function resetFormCompletely() {
  waiverForm.reset();
  showIdQuality("");

  currentTowbookCallId = "";

  clearPendingUpload();

  updateSections();
  clearSignature();
  setTodayDate();
  updateJobNumberDisplay();
  updatePoDisplay("");
  updateDeclinedToSignState();

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });
}

// ==================== VALIDATION ====================

function getVisibleRequiredFields() {
  return Array.from(
    waiverForm.querySelectorAll("[required]")
  ).filter(
    field => field.offsetParent !== null
  );
}

function updateDeclinedToSignState() {
  const isOverrideChecked =
    declinedToSignOverride.checked;

  notesField.required =
    isOverrideChecked;

  if (declinedSignMarker) {
    declinedSignMarker.classList.toggle(
      "hidden",
      !isOverrideChecked
    );
  }

  if (isOverrideChecked) {
    notesField.placeholder =
      "Required: explain why the customer declined to sign the waiver.";

    signatureCanvas.classList.add(
      "signature-optional"
    );

    if (verificationSection) {
      verificationSection.classList.add(
        "hidden"
      );
    }

    if (idVerifiedCheckbox) {
      idVerifiedCheckbox.required = false;
    }

    /*
     * If the customer declines to sign, they may also refuse to provide ID.
     * In that case the ID photo is intentionally not required.
     */
    if (customerIdPhotoInput) {
      customerIdPhotoInput.required = false;
    }
  } else {
    notesField.placeholder =
      "Optional notes about the service...";

    signatureCanvas.classList.remove(
      "signature-optional"
    );

    if (verificationSection) {
      verificationSection.classList.remove(
        "hidden"
      );
    }

    if (idVerifiedCheckbox) {
      idVerifiedCheckbox.required = true;
    }

    if (customerIdPhotoInput) {
      customerIdPhotoInput.required = true;
    }
  }
}

function validateVisibleFields() {
  updateDeclinedToSignState();
  updateSections();

  if (
    generalReleaseInitials &&
    !generalReleaseInitials.value.trim()
  ) {
    alert(
      "Customer initials are required for the General Release."
    );

    generalReleaseInitials.focus();

    return false;
  }

  const selected =
    jobType.value;

  if (
    selected === "lockout" &&
    lockoutInitials &&
    !lockoutInitials.value.trim()
  ) {
    alert(
      "Customer initials are required for the Lockout section."
    );

    lockoutInitials.focus();

    return false;
  }

  if (
    selected === "tire" &&
    tireInitials &&
    !tireInitials.value.trim()
  ) {
    alert(
      "Customer initials are required for the Tire Service section."
    );

    tireInitials.focus();

    return false;
  }

  if (
    selected === "fuel" &&
    fuelInitials &&
    !fuelInitials.value.trim()
  ) {
    alert(
      "Customer initials are required for the Fuel Delivery section."
    );

    fuelInitials.focus();

    return false;
  }

  if (
    selected === "jump" &&
    jumpInitials &&
    !jumpInitials.value.trim()
  ) {
    alert(
      "Customer initials are required for the Jump Start section."
    );

    jumpInitials.focus();

    return false;
  }

  if (
    selected === "outofscope" &&
    outOfScopeInitials &&
    !outOfScopeInitials.value.trim()
  ) {
    alert(
      "Customer initials are required for the Out of Scope section."
    );

    outOfScopeInitials.focus();

    return false;
  }

  if (!declinedToSignOverride.checked) {
    if (
      !idVerifiedCheckbox ||
      !idVerifiedCheckbox.checked
    ) {
      alert(
        "Driver must verify the customer's ID before submitting the waiver."
      );

      if (idVerifiedCheckbox) {
        idVerifiedCheckbox.focus();
      }

      return false;
    }
  }

  if (
    !declinedToSignOverride.checked &&
    (
      !customerIdPhotoInput ||
      !customerIdPhotoInput.files ||
      customerIdPhotoInput.files.length === 0
    )
  ) {
    alert(
      "Customer ID photo is required before submitting the waiver."
    );

    if (customerIdPhotoInput) {
      customerIdPhotoInput.focus();
    }

    return false;
  }

  for (
    const field of getVisibleRequiredFields()
  ) {
    if (
      field === notesField &&
      declinedToSignOverride.checked &&
      !field.value.trim()
    ) {
      alert(
        "Additional Notes are required when the customer declines to sign."
      );

      field.focus();

      return false;
    }

    if (field.type === "radio") {
      const group =
        waiverForm.querySelectorAll(
          `input[name="${field.name}"]`
        );

      const oneChecked =
        Array.from(group).some(
          radio => radio.checked
        );

      if (!oneChecked) {
        return alertFail(field);
      }
    } else if (
      field.type === "checkbox"
    ) {
      if (!field.checked) {
        return alertFail(field);
      }
    } else if (
      field.type === "file"
    ) {
      if (
        !field.files ||
        field.files.length === 0
      ) {
        return alertFail(field);
      }
    } else if (
      !field.value.trim()
    ) {
      return alertFail(field);
    }
  }

  if (
    declinedToSignOverride.checked
  ) {
    return true;
  }

  if (!hasSignature) {
    alert(
      "Customer signature is required unless the decline override box is checked."
    );

    return false;
  }

  return true;
}

function alertFail(field) {
  alert(
    "Please complete all required fields."
  );

  field.focus();

  return false;
}

// ==================== TIMESTAMP ====================

function buildSaveTimestampText() {
  const now = new Date();

  return `Saved: ${now.toLocaleDateString()} ${now.toLocaleTimeString()}`;
}

function addCaptureTimestamp() {
  const existing =
    document.getElementById(
      "captureTimestampStamp"
    );

  if (existing) {
    existing.remove();
  }

  const stamp =
    document.createElement("div");

  stamp.id =
    "captureTimestampStamp";

  stamp.textContent =
    buildSaveTimestampText();

  stamp.style.marginTop = "18px";
  stamp.style.paddingTop = "10px";
  stamp.style.borderTop =
    "2px solid #d0d7de";
  stamp.style.fontSize = "14px";
  stamp.style.fontWeight = "700";
  stamp.style.color = "#111";
  stamp.style.textAlign = "right";
  stamp.style.background = "#fff";

  captureArea.appendChild(stamp);

  return stamp;
}

function removeCaptureTimestamp() {
  const existing =
    document.getElementById(
      "captureTimestampStamp"
    );

  if (existing) {
    existing.remove();
  }
}

// ==================== IMAGE HELPERS ====================

async function canvasToBlob(canvas) {
  return await new Promise(resolve => {
    canvas.toBlob(
      resolve,
      "image/jpeg",
      0.85
    );
  });
}

async function saveImageFromCanvas(
  canvas,
  filename
) {
  const blob =
    await canvasToBlob(canvas);

  if (!blob) {
    throw new Error(
      "Could not create image file."
    );
  }

  if (!currentTowbookCallId) {
    throw new Error(
      "No Towbook call is loaded. Tap Generate Job Info first."
    );
  }

  const formData =
    new FormData();

  formData.append(
    "file",
    blob,
    filename
  );

  formData.append(
    "job_number",
    jobNumberInput.value.trim()
  );

  formData.append(
    "call_id",
    currentTowbookCallId
  );

  const res =
    await fetch(
      `${API_URL}/upload-waiver`,
      {
        method: "POST",
        credentials: "include",
        body: formData
      }
    );

  const raw =
    await res.text();

  let data = {};

  try {
    data =
      raw ? JSON.parse(raw) : {};
  } catch (e) {
    data = {
      error:
        raw ||
        `Upload failed (${res.status})`
    };
  }

  if (!res.ok) {
    throw new Error(
      data.error ||
      data.message ||
      "Upload failed."
    );
  }

  return data;
}

function getUploadFileExtension(file) {
  const name =
    (
      file &&
      file.name
        ? file.name
        : ""
    ).toLowerCase();

  const match =
    name.match(
      /\.[a-z0-9]{2,5}$/
    );

  if (match) {
    return match[0];
  }

  const type =
    file && file.type
      ? file.type.toLowerCase()
      : "";

  if (type.includes("png")) {
    return ".png";
  }

  if (type.includes("webp")) {
    return ".webp";
  }

  if (type.includes("gif")) {
    return ".gif";
  }

  if (type.includes("heic")) {
    return ".heic";
  }

  if (type.includes("heif")) {
    return ".heif";
  }

  return ".jpg";
}

async function uploadFileToTowbook(
  file,
  filename
) {
  if (!file) {
    throw new Error(
      "Missing file to upload."
    );
  }

  if (!currentTowbookCallId) {
    throw new Error(
      "No Towbook call is loaded. Tap Generate Job Info first."
    );
  }

  const formData =
    new FormData();

  formData.append(
    "file",
    file,
    filename
  );

  formData.append(
    "job_number",
    jobNumberInput.value.trim()
  );

  formData.append(
    "call_id",
    currentTowbookCallId
  );

  const res =
    await fetch(
      `${API_URL}/upload-waiver`,
      {
        method: "POST",
        credentials: "include",
        body: formData
      }
    );

  const raw =
    await res.text();

  let data = {};

  try {
    data =
      raw ? JSON.parse(raw) : {};
  } catch (e) {
    data = {
      error:
        raw ||
        `Upload failed (${res.status})`
    };
  }

  if (!res.ok) {
    throw new Error(
      data.error ||
      data.message ||
      "Upload failed."
    );
  }

  return data;
}

function splitCanvasIntoTwo(
  sourceCanvas
) {
  const width =
    sourceCanvas.width;

  const height =
    sourceCanvas.height;

  const overlap =
    Math.floor(
      height * 0.08
    );

  const halfHeight =
    Math.ceil(
      height / 2
    );

  const topHeight =
    Math.min(
      height,
      halfHeight + overlap
    );

  const bottomStartY =
    Math.max(
      0,
      halfHeight - overlap
    );

  const bottomHeight =
    height - bottomStartY;

  const topCanvas =
    document.createElement(
      "canvas"
    );

  topCanvas.width =
    width;

  topCanvas.height =
    topHeight;

  const bottomCanvas =
    document.createElement(
      "canvas"
    );

  bottomCanvas.width =
    width;

  bottomCanvas.height =
    bottomHeight;

  const topCtx =
    topCanvas.getContext("2d");

  const bottomCtx =
    bottomCanvas.getContext("2d");

  topCtx.fillStyle =
    "#fff";

  topCtx.fillRect(
    0,
    0,
    topCanvas.width,
    topCanvas.height
  );

  topCtx.drawImage(
    sourceCanvas,
    0,
    0,
    width,
    topHeight,
    0,
    0,
    width,
    topHeight
  );

  bottomCtx.fillStyle =
    "#fff";

  bottomCtx.fillRect(
    0,
    0,
    bottomCanvas.width,
    bottomCanvas.height
  );

  bottomCtx.drawImage(
    sourceCanvas,
    0,
    bottomStartY,
    width,
    bottomHeight,
    0,
    0,
    width,
    bottomHeight
  );

  return [
    topCanvas,
    bottomCanvas
  ];
}

// ==================== LOCAL ID PHOTO QUALITY ====================
// A conservative blur screen, not an identity or OCR check. The photo is
// decoded locally; neither the sample pixels nor its score are sent anywhere.
const idPhotoQualityStatus = document.getElementById("idPhotoQualityStatus");
const idPhotoQualityCache = new WeakMap();

function measureIdPhotoSharpness(rgba, width, height) {
  const gray = new Float32Array(width * height);
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
    gray[i] = rgba[j] * .299 + rgba[j + 1] * .587 + rgba[j + 2] * .114;
  }
  // Use local tiles rather than the whole-frame variance: smooth license
  // backgrounds are normal, and one sharp border should not decide the score.
  const scores = [];
  const left = Math.max(1, Math.floor(width * .10));
  const top = Math.max(1, Math.floor(height * .10));
  const right = Math.min(width - 1, Math.ceil(width * .90));
  const bottom = Math.min(height - 1, Math.ceil(height * .90));
  const tile = 64;
  for (let y0 = top; y0 + 24 <= bottom; y0 += tile) {
    for (let x0 = left; x0 + 24 <= right; x0 += tile) {
      let sum = 0, squares = 0, n = 0;
      for (let y = y0; y < Math.min(y0 + tile, bottom); y++) {
        for (let x = x0; x < Math.min(x0 + tile, right); x++) {
          const i = y * width + x;
          const v = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - width] - gray[i + width];
          sum += v;
          squares += v * v;
          n++;
        }
      }
      if (n) scores.push(Math.max(0, squares / n - (sum / n) ** 2));
    }
  }
  scores.sort((a, b) => b - a);
  // Reject only very low detail throughout the central region. This threshold
  // is deliberately conservative and must be calibrated on actual phones.
  const sharpTiles = scores.filter(score => score >= 18).length;
  const needed = Math.max(2, Math.ceil(scores.length * .05));
  return { ok: scores.length >= 2 && sharpTiles >= needed,
    sharpTiles, needed, score: scores[Math.min(needed - 1, scores.length - 1)] || 0 };
}

async function inspectIdPhoto(file) {
  if (!file || !file.size || file.size > 25000000) {
    return { ok: false, message: "Retake the ID photo. The image is empty or too large." };
  }
  let bitmap = null, image = null, url = null, canvas = null;
  try {
    if (typeof createImageBitmap === "function") {
      try { bitmap = await createImageBitmap(file); } catch (_) { /* use image element */ }
    }
    if (!bitmap) {
      url = URL.createObjectURL(file);
      image = new Image();
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = reject;
        image.src = url;
      });
    }
    const source = bitmap || image;
    const width = bitmap ? bitmap.width : image.naturalWidth;
    const height = bitmap ? bitmap.height : image.naturalHeight;
    if (Math.min(width, height) < 480) {
      return { ok: false, message: "Retake the ID photo. It is too small to read clearly." };
    }
    const scale = Math.min(1, 1200 / Math.max(width, height));
    canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    const sample = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const result = measureIdPhotoSharpness(sample.data, canvas.width, canvas.height);
    return result.ok ? { ok: true } : {
      ok: false, message: "ID photo appears blurry or unreadable. Retake it closer to the ID, with good lighting and the lettering in focus."
    };
  } catch (_) {
    return { ok: false, message: "This ID photo could not be checked. Retake it using your phone's camera." };
  } finally {
    if (bitmap) bitmap.close();
    if (url) URL.revokeObjectURL(url);
    if (canvas) { canvas.width = 0; canvas.height = 0; }
    if (image) { image.onload = null; image.onerror = null; image.removeAttribute("src"); }
  }
}

function selectedIdPhoto() {
  return customerIdPhotoInput && customerIdPhotoInput.files ? customerIdPhotoInput.files[0] || null : null;
}
function qualityCheckFor(file) {
  if (!file) return Promise.resolve({ ok: false, message: "Customer ID photo is required." });
  if (!idPhotoQualityCache.has(file)) idPhotoQualityCache.set(file, inspectIdPhoto(file));
  return idPhotoQualityCache.get(file);
}
function showIdQuality(message) {
  if (idPhotoQualityStatus) idPhotoQualityStatus.textContent = message;
}
if (customerIdPhotoInput) {
  customerIdPhotoInput.addEventListener("change", async () => {
    const file = selectedIdPhoto();
    if (!file) { showIdQuality(""); return; }
    if (pendingUploadPackage) {
      showIdQuality("A waiver is already prepared. Retry that submission or reset the form first.");
      return;
    }
    showIdQuality("Checking photo clarity...");
    const result = await qualityCheckFor(file);
    if (selectedIdPhoto() !== file) return;
    if (!result.ok) {
      customerIdPhotoInput.value = "";
      showIdQuality(result.message);
    } else {
      showIdQuality("Photo clarity check passed. Keep the ID lettering readable.");
    }
  });
}

// ==================== END LOCAL ID PHOTO QUALITY ====================

// ==================== BUILD UPLOAD PACKAGE ====================

async function buildUploadPackage() {
  const declinedAtCapture = declinedToSignOverride.checked;
  const checkedIdFile = declinedAtCapture ? null : selectedIdPhoto();
  if (!declinedAtCapture) {
    const quality = await qualityCheckFor(checkedIdFile);
    if (!quality.ok) {
      if (selectedIdPhoto() === checkedIdFile && customerIdPhotoInput) customerIdPhotoInput.value = "";
      showIdQuality(quality.message);
      throw new Error(quality.message);
    }
    if (selectedIdPhoto() !== checkedIdFile) throw new Error("ID photo changed. Please try submitting again.");
  }
  updateJobNumberDisplay();

  const stampElement = addCaptureTimestamp();

  try {
    const canvas = await html2canvas(
      captureArea,
      {
        scale: 2,
        useCORS: true,
        backgroundColor: "#fff",
        windowWidth: 900,

        onclone: clonedDoc => {
          const clonedCaptureArea = clonedDoc.getElementById("captureArea");

          if (clonedCaptureArea) {
            clonedCaptureArea.style.width = "900px";
            clonedCaptureArea.style.maxWidth = "900px";
            clonedCaptureArea.style.margin = "0 auto";
            clonedCaptureArea.style.background = "#fff";
            clonedCaptureArea.style.padding = "24px";
            clonedCaptureArea.style.boxSizing = "border-box";
          }
        }
      }
    );

    const job = jobNumberInput.value.trim() || "NOJOB";
    const date =
      document.getElementById("serviceDate").value ||
      new Date().toISOString().split("T")[0];
    const filenameBase = `${job}_${date}`;

    const [topCanvas, bottomCanvas] = splitCanvasIntoTwo(canvas);

    if (declinedToSignOverride.checked !== declinedAtCapture ||
        (!declinedAtCapture && selectedIdPhoto() !== checkedIdFile)) {
      throw new Error("ID photo or signature status changed. Please try submitting again.");
    }
    const customerIdFile = checkedIdFile;

    const part1Blob = await canvasToBlob(topCanvas);
    const part2Blob = await canvasToBlob(bottomCanvas);

    if (!part1Blob || !part2Blob) {
      throw new Error("Could not create both waiver image files.");
    }

    return {
      submissionId: createSubmissionId(),
      jobNumber: job,
      callId: currentTowbookCallId,
      declinedToSign: declinedToSignOverride.checked,
      customerIdFile,
      customerIdFilename: customerIdFile
        ? `${filenameBase}_customer_id${getUploadFileExtension(customerIdFile)}`
        : null,
      part1Blob,
      part2Blob,
      part1Filename: `${filenameBase}_part1.jpg`,
      part2Filename: `${filenameBase}_part2.jpg`
    };
  } finally {
    if (stampElement) {
      removeCaptureTimestamp();
    }
  }
}

async function queuePendingUpload() {
  if (!pendingUploadPackage) {
    throw new Error("No upload package is ready.");
  }

  const pkg = pendingUploadPackage;

  if (jobNumberInput.value.trim() !== pkg.jobNumber) {
    throw new Error(
      "The job number changed after the upload started. Start the waiver again."
    );
  }

  if (currentTowbookCallId !== pkg.callId) {
    throw new Error(
      "The Towbook call changed after the upload started. Start the waiver again."
    );
  }

  const formData = new FormData();
  formData.append("submission_id", pkg.submissionId);
  formData.append("job_number", pkg.jobNumber);
  formData.append("call_id", pkg.callId);
  formData.append("declined_to_sign", pkg.declinedToSign ? "true" : "false");
  if (pkg.customerIdFile) {
    formData.append("customer_id", pkg.customerIdFile, pkg.customerIdFilename);
  }
  formData.append("part1", pkg.part1Blob, pkg.part1Filename);
  formData.append("part2", pkg.part2Blob, pkg.part2Filename);

  const res = await fetch(`${API_URL}/queue-waiver`, {
    method: "POST",
    credentials: "include",
    body: formData
  });

  const raw = await res.text();
  let data = {};

  try {
    data = raw ? JSON.parse(raw) : {};
  } catch (e) {
    data = {
      error: raw || `Queue request failed (${res.status})`
    };
  }

  if (!res.ok) {
    throw new Error(
      data.error || data.message || "Could not send waiver to the server."
    );
  }

  return data;
}

// ==================== TOWBOOK ====================

function mapJobType(reason) {
  const r =
    (reason || "")
      .toLowerCase();

  if (r.includes("jump")) {
    return "jump";
  }

  if (r.includes("lockout")) {
    return "lockout";
  }

  if (r.includes("tire")) {
    return "tire";
  }

  if (r.includes("fuel")) {
    return "fuel";
  }

  if (r.includes("scope")) {
    return "outofscope";
  }

  return "";
}

async function pullFromTowbook(
  jobNumber
) {
  const res =
    await fetch(
      `${API_URL}/towbook-call?jobNumber=${encodeURIComponent(jobNumber)}`,
      {
        credentials: "include"
      }
    );

  const raw =
    await res.text();

  let data = {};

  try {
    data =
      raw ? JSON.parse(raw) : {};
  } catch (e) {
    throw new Error(
      raw ||
      `Towbook request failed (${res.status})`
    );
  }

  if (!res.ok) {
    throw new Error(
      data.error ||
      "Towbook error."
    );
  }

  document.getElementById(
    "customerName"
  ).value =
    data.customer_name || "";

  document.getElementById(
    "phone"
  ).value =
    data.phone || "";

  document.getElementById(
    "vehicle"
  ).value =
    data.vehicle || "";

  updatePoDisplay(
    data.po || ""
  );

  currentTowbookCallId =
    data.call_id || "";

  if (data.job_type) {
    const mapped =
      mapJobType(
        data.job_type
      );

    if (mapped) {
      jobType.value =
        mapped;

      updateSections();
    }
  }
}

// ==================== TOWBOOK BUTTON ====================

if (pullBtn) {
  if (
    TOWBOOK_PULL_DISABLED
  ) {
    pullBtn.disabled =
      true;

    pullBtn.textContent =
      "Job Info Disabled";

    pullBtn.title =
      "Temporary disable to reduce NAS load.";

    pullBtn.style.background =
      "#666";
  } else {
    pullBtn.addEventListener(
      "click",
      async () => {
        const jobNum =
          jobNumberInput.value.trim();

        if (
          !jobNum ||
          jobNum.length < 3
        ) {
          alert(
            "Please enter a valid Job Number first."
          );

          return;
        }

        clearPendingUpload();

        const originalText =
          pullBtn.textContent;

        pullBtn.disabled =
          true;

        pullBtn.textContent =
          "Generating Job Info...";

        pullBtn.style.background =
          "#666";

        try {
          await pullFromTowbook(
            jobNum
          );

          alert(
            "✅ Job info generated successfully!"
          );
        } catch (err) {
          console.error(err);

          if (
            (
              err.message || ""
            )
              .toLowerCase()
              .includes(
                "login required"
              )
          ) {
            showLoginScreen();

            setLoginMessage(
              "Your session expired. Please log in again.",
              "error"
            );
          }

          alert(
            err.message ||
            "Could not connect to Towbook."
          );
        } finally {
          pullBtn.disabled =
            false;

          pullBtn.textContent =
            originalText;

          pullBtn.style.background =
            "#1f6feb";
        }
      }
    );
  }
}

// ==================== EVENTS ====================

jobType.addEventListener(
  "change",
  () => {
    updateSections();
    clearPendingUpload();
  }
);

declinedToSignOverride.addEventListener(
  "change",
  () => {
    updateDeclinedToSignState();
    clearPendingUpload();
  }
);

jobNumberInput.addEventListener(
  "input",
  () => {
    hideUploadReceipt();
    updateJobNumberDisplay();

    /*
     * Changing the job invalidates any
     * partially-created upload package.
     */
    clearPendingUpload();
  }
);

jobNumberInput.addEventListener(
  "change",
  async () => {
    const jobNum =
      jobNumberInput.value.trim();

    updateJobNumberDisplay();
    clearPendingUpload();

    if (
      !jobNum ||
      TOWBOOK_PULL_DISABLED
    ) {
      return;
    }

    try {
      await pullFromTowbook(
        jobNum
      );
    } catch (err) {
      console.error(err);
    }
  }
);

resetBtn.addEventListener(
  "click",
  () => {
    if (
      confirm(
        "Start fresh?"
      )
    ) {
      hideUploadReceipt();
      resetFormCompletely();
    }
  }
);

// ==================== SAVE / RETRY BUTTON ====================

saveBtn.addEventListener(
  "click",
  async () => {
    if (!pendingUploadPackage) {
      if (!validateVisibleFields()) {
        return;
      }

      if (!currentTowbookCallId) {
        alert(
          "No Towbook call is loaded. Tap Generate Job Info first."
        );
        return;
      }

      hideUploadReceipt();
      saveBtn.disabled = true;
      saveBtn.textContent = "Preparing Waiver...";

      try {
        pendingUploadPackage = await buildUploadPackage();
      } catch (err) {
        console.error(err);
        saveBtn.disabled = false;
        saveBtn.textContent = "Upload Form";
        alert(err.message || "Could not prepare waiver.");
        return;
      }
    }

    saveBtn.disabled = true;
    saveBtn.textContent = "Sending Waiver to Server...";

    try {
      const result = await queuePendingUpload();

      showUploadReceipt(result);

      // The server has durably stored all three files at this point.
      // The phone/browser is no longer responsible for the Towbook upload.
      resetFormCompletely();
    } catch (err) {
      console.error("QUEUE_WAIVER_ERROR:", err);

      // Keep the complete package in browser memory so a network failure can
      // retry the exact same submission ID without creating duplicates.
      updateRetryButton();

      alert(
        `${err.message || "Could not send waiver to the server."}\n\nThe waiver is still on this device. Tap Retry Sending Waiver.`
      );
    }
  }
);

// ==================== SIGNATURE ====================

function resizeCanvas() {
  const ratio =
    Math.max(
      window.devicePixelRatio || 1,
      1
    );

  const rect =
    signatureCanvas.getBoundingClientRect();

  signatureCanvas.width =
    rect.width * ratio;

  signatureCanvas.height =
    rect.height * ratio;

  sigCtx =
    signatureCanvas.getContext(
      "2d"
    );

  sigCtx.setTransform(
    1,
    0,
    0,
    1,
    0,
    0
  );

  sigCtx.scale(
    ratio,
    ratio
  );

  sigCtx.lineWidth =
    2;

  sigCtx.lineCap =
    "round";

  sigCtx.strokeStyle =
    "#000";
}

function setupSignaturePad() {
  resizeCanvas();

  signatureCanvas.addEventListener(
    "pointerdown",
    startDraw
  );

  signatureCanvas.addEventListener(
    "pointermove",
    draw
  );

  window.addEventListener(
    "pointerup",
    endDraw
  );

  signatureCanvas.addEventListener(
    "pointerleave",
    endDraw
  );

  clearSignatureBtn.addEventListener(
    "click",
    clearSignature
  );

  window.addEventListener(
    "resize",
    handleCanvasResize
  );
}

function handleCanvasResize() {
  if (
    appScreen.classList.contains(
      "hidden"
    )
  ) {
    return;
  }

  const existing =
    signatureCanvas.toDataURL();

  resizeCanvas();

  const img =
    new Image();

  img.onload =
    () => {
      sigCtx.drawImage(
        img,
        0,
        0,
        signatureCanvas.clientWidth,
        signatureCanvas.clientHeight
      );
    };

  img.src =
    existing;
}

function getPoint(e) {
  const rect =
    signatureCanvas.getBoundingClientRect();

  if (
    e.touches &&
    e.touches.length > 0
  ) {
    return {
      x:
        e.touches[0].clientX -
        rect.left,

      y:
        e.touches[0].clientY -
        rect.top
    };
  }

  return {
    x:
      e.clientX -
      rect.left,

    y:
      e.clientY -
      rect.top
  };
}

function startDraw(e) {
  e.preventDefault();

  drawing =
    true;

  hasSignature =
    true;

  const point =
    getPoint(e);

  sigCtx.beginPath();

  sigCtx.moveTo(
    point.x,
    point.y
  );
}

function draw(e) {
  if (!drawing) {
    return;
  }

  e.preventDefault();

  const point =
    getPoint(e);

  sigCtx.lineTo(
    point.x,
    point.y
  );

  sigCtx.stroke();
}

function endDraw() {
  drawing =
    false;
}

function clearSignature() {
  if (!sigCtx) {
    return;
  }

  sigCtx.clearRect(
    0,
    0,
    signatureCanvas.width,
    signatureCanvas.height
  );

  hasSignature =
    false;
}

// ==================== INIT ====================

let signatureInitialized =
  false;

function ensureSignaturePadReady() {
  if (
    !signatureInitialized
  ) {
    setupSignaturePad();

    signatureInitialized =
      true;
  } else {
    resizeCanvas();
  }
}

window.addEventListener(
  "load",
  async () => {
    updateSections();
    setTodayDate();
    updateJobNumberDisplay();
    updatePoDisplay("");
    updateDeclinedToSignState();

    initialsFields.forEach(
      field => {
        if (!field) {
          return;
        }

        field.addEventListener(
          "input",
          () => {
            field.value =
              field.value
                .toUpperCase()
                .replace(
                  /[^A-Z]/g,
                  ""
                );
          }
        );
      }
    );

    await checkAuthStatus();
  }
);