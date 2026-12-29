const SAVED = 'adda-drafts'

/** Unsent text by user and chat, so switching chats or updating the app does not lose it. */
export const drafts = new Map<string, string>(JSON.parse(sessionStorage.getItem(SAVED) ?? '[]'))
addEventListener('pagehide', () => sessionStorage.setItem(SAVED, JSON.stringify([...drafts])))
