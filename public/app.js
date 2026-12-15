const form = document.querySelector("#address-form");
const addressInput = document.querySelector("#address");
const preview = document.querySelector("#preview");
const loading = document.querySelector("#viewer-loading");
const loadingState = document.querySelector("#loading-state");
const pageLabel = document.querySelector("#page-label");
const goButton = document.querySelector("#go-button");
const homeButton = document.querySelector("#home-button");
const reloadButton = document.querySelector("#reload-button");
const newTabButton = document.querySelector("#new-tab-button");

const ROOT_DOMAIN = "spawn.co";
let currentProxyPath = "/proxy/spawn.co/";

function isAllowedHost(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return host === ROOT_DOMAIN || host.endsWith("." + ROOT_DOMAIN);
}

function makeProxyPath(value) {
  const cleaned = value.trim();
  if (!cleaned) throw new Error("Enter a Spawn address first.");

  let target;
  try {
    target = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(cleaned) ? cleaned : "https://" + cleaned);
  } catch {
    throw new Error("That address does not look valid.");
  }

  if (target.protocol !== "https:" && target.protocol !== "http:") {
    throw new Error("Only secure web addresses are supported.");
  }
  if (!isAllowedHost(target.hostname)) {
    throw new Error("This preview only supports spawn.co and its subdomains.");
  }
  if (target.username || target.password || (target.port && target.port !== "443")) {
    throw new Error("Credentials and custom ports are not supported.");
  }

  target.protocol = "https:";
  target.port = "";
  return "/proxy/" + target.hostname.toLowerCase() + target.pathname + target.search + target.hash;
}

function showLoading() {
  loading.classList.remove("hidden");
  loadingState.classList.remove("loaded");
  loadingState.innerHTML = '<span class="mini-spinner"></span> Connecting…';
}

function navigate(value) {
  try {
    const path = makeProxyPath(value);
    currentProxyPath = path;
    addressInput.value = value.startsWith("http") ? value : "https://" + value;
    const parsed = new URL(addressInput.value);
    pageLabel.textContent = parsed.hostname;
    showLoading();
    preview.src = path;
    goButton.disabled = false;
  } catch (error) {
    loadingState.textContent = error.message;
    loadingState.classList.remove("loaded");
    addressInput.setAttribute("aria-invalid", "true");
    addressInput.focus();
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  addressInput.removeAttribute("aria-invalid");
  navigate(addressInput.value);
});

homeButton.addEventListener("click", () => {
  addressInput.value = "https://spawn.co/";
  navigate(addressInput.value);
});

reloadButton.addEventListener("click", () => {
  showLoading();
  preview.src = currentProxyPath;
});

newTabButton.addEventListener("click", () => {
  window.open(currentProxyPath, "_blank", "noopener,noreferrer");
});

preview.addEventListener("load", () => {
  loading.classList.add("hidden");
  loadingState.classList.add("loaded");
  loadingState.textContent = "Preview loaded";
});

fetch("/health")
  .then((response) => {
    if (!response.ok) throw new Error("Server unavailable");
    return response.json();
  })
  .then((data) => {
    if (data.ok && Array.isArray(data.allowed) && data.allowed.includes("*.spawn.co")) {
      loadingState.textContent = "Spawn preview ready";
    } else {
      loadingState.textContent = "Server configuration needs checking";
    }
  })
  .catch(() => {
    loadingState.textContent = "Server status unavailable";
  });