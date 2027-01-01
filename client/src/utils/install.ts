import { useSyncExternalStore } from 'react';
import { isDemoMode } from '../demo/config';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallState = 'installed' | 'ready' | 'ios' | 'insecure' | 'manual';

let pending: InstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

export function isStandalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function isApplePhoneOrTablet(): boolean {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** Called once at start-up: the browser offers the installation early, often before the page is drawn. */
export function setUpInstall(): void {
  if (isDemoMode) return;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    pending = event as InstallPromptEvent;
    changed();
  });
  window.addEventListener('appinstalled', () => {
    pending = null;
    installed = true;
    changed();
  });
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }
}

function readState(): InstallState {
  if (installed || isStandalone()) return 'installed';
  if (pending) return 'ready';
  if (isApplePhoneOrTablet()) return 'ios';
  return window.isSecureContext ? 'manual' : 'insecure';
}

export function useInstall(): { state: InstallState; install: () => Promise<void> } {
  const state = useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, readState);
  return {
    state,
    install: async () => {
      const event = pending;
      if (!event) return;
      await event.prompt();
      await event.userChoice;
      pending = null;
      changed();
    },
  };
}
