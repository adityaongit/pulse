/** The insight keys dismissed in this browser on the cookie's day. The page and the card both filter by it, so a dismissed card never flashes. */
export const dismissedInsights = (value: string | undefined) => value?.split(".").filter(Boolean) ?? []

/** ponytail: per browser, two days; a user_prefs row if dismissals should follow the person across devices. */
export const saveDismissed = (cookie: string, keys: string[]) => {
  document.cookie = `${cookie}=${keys.join(".")}; path=/; max-age=172800; samesite=lax`
}
