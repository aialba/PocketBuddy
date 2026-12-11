const signupForm = document.querySelector("#signup-form");

signupForm?.addEventListener("submit", event => {
  event.preventDefault();
  window.PocketBuddy.register(signupForm);
});
