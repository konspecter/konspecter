import { createContext } from "react";

/**
 * Closes Settings on small screens: back past it to the page it was opened
 * from (or the list), as the island's Settings button does when pressed
 * again. The layout provides it; null on wide screens, where Settings has no
 * close button.
 */
export const SettingsClose = createContext<(() => void) | null>(null);
