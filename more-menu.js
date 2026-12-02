const moreOverlay = document.getElementById("moreOverlay");
const moreTrigger = document.querySelector("[data-more-open]");
const desktopMoreOptions = document.getElementById("desktopMoreOptions");
const moreCloseButtons = document.querySelectorAll("[data-more-close]");
const moreToast = document.getElementById("toast");
const moreLabel = moreTrigger.querySelector(".nav-text");
const mobileMenuBreakpoint = window.matchMedia("(max-width: 650px)");
let morePreviousFocus;
let moreToastTimer;

function setMoreExpanded(expanded) {
  moreTrigger.setAttribute("aria-expanded", String(expanded));
  moreLabel.textContent = expanded ? "Less" : "More";
}

function closeMoreMenu() {
  const mobileMenuWasOpen = !moreOverlay.hidden;
  const menuWasOpen = mobileMenuWasOpen || !desktopMoreOptions.hidden;
  if (!menuWasOpen) return;

  moreOverlay.hidden = true;
  desktopMoreOptions.hidden = true;
  setMoreExpanded(false);
  if (mobileMenuWasOpen) {
    document.body.style.overflow = "";
  }
  if (morePreviousFocus) morePreviousFocus.focus();
}

if (mobileMenuBreakpoint.addEventListener) {
  mobileMenuBreakpoint.addEventListener("change", closeMoreMenu);
} else {
  mobileMenuBreakpoint.addListener(closeMoreMenu);
}

moreTrigger.addEventListener("click", () => {
  if (moreTrigger.getAttribute("aria-expanded") === "true") {
    closeMoreMenu();
    return;
  }

  morePreviousFocus = moreTrigger;
  setMoreExpanded(true);
  if (window.matchMedia("(max-width: 650px)").matches) {
    moreOverlay.hidden = false;
    document.body.style.overflow = "hidden";
    moreOverlay.querySelector(".more-close").focus();
  } else {
    desktopMoreOptions.hidden = false;
  }
});

moreCloseButtons.forEach((button) => button.addEventListener("click", closeMoreMenu));

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeMoreMenu();
});

document.querySelectorAll("[data-more-action]").forEach((button) => {
  button.addEventListener("click", () => {
    const messages = {
      profile: "Profile is coming soon",
      history: "Conversation history is coming soon",
      settings: "Settings are coming soon",
      logout: "Sign out isn't available in this prototype"
    };
    closeMoreMenu();
    moreToast.textContent = messages[button.dataset.moreAction];
    moreToast.classList.add("visible");
    window.clearTimeout(moreToastTimer);
    moreToastTimer = window.setTimeout(() => moreToast.classList.remove("visible"), 2300);
  });
});
