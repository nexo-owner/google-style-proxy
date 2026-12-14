const form = document.querySelector(".search-form");
const input = document.querySelector("#query");
const clearButton = document.querySelector("#clear");
const searchButton = document.querySelector("#search-button");
const hint = document.querySelector("#hint");

function submitSearch() {
  const query = input.value.trim();
  if (!query) {
    hint.textContent = "Type something in the search box first.";
    input.focus();
    return;
  }
  form.requestSubmit();
}

input.addEventListener("input", () => {
  clearButton.hidden = input.value.length === 0;
  hint.textContent = "Press Enter or choose Search the web.";
});

clearButton.addEventListener("click", () => {
  input.value = "";
  clearButton.hidden = true;
  hint.textContent = "Search box cleared.";
  input.focus();
});

searchButton.addEventListener("click", submitSearch);

form.addEventListener("submit", (event) => {
  if (!input.value.trim()) {
    event.preventDefault();
    hint.textContent = "Type something in the search box first.";
    input.focus();
  }
});

fetch("/health")
  .then((response) => {
    if (!response.ok) throw new Error("Server check failed");
    return response.json();
  })
  .then((data) => {
    hint.textContent = data.ok
      ? "Server connected · Try the local proxy demo."
      : "Server response received.";
  })
  .catch(() => {
    hint.textContent = "The page loaded, but the server status could not be checked.";
  });
