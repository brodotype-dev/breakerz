'use client';

import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'breakiq:install-dismissed';

export default function InstallPrompt() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  // iOS Safari doesn't fire `beforeinstallprompt`, so we detect the platform
  // up-front and show a manual "Add to Home Screen" hint instead.
  const [showIosHint] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const ua = window.navigator.userAgent;
    return /iPhone|iPad|iPod/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
  });
  const [dismissed, setDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    if (localStorage.getItem(DISMISS_KEY) !== null) return true;
    // Already running standalone — no prompt needed.
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      // @ts-expect-error iOS Safari
      window.navigator.standalone === true;
    return standalone;
  });

  useEffect(() => {
    if (dismissed) return;
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, [dismissed]);

  if (dismissed) return null;
  if (!deferred && !showIosHint) return null;

  const handleDismiss = () => {
    localStorage.setItem(DISMISS_KEY, '1');
    setDismissed(true);
  };

  const handleInstall = async () => {
    if (!deferred) return;
    await deferred.prompt();
    await deferred.userChoice;
    setDeferred(null);
    setDismissed(true);
    localStorage.setItem(DISMISS_KEY, '1');
  };

  return (
    <div className="fixed right-3 bottom-3 left-3 z-50 flex items-start gap-3 rounded-lg border border-rule bg-panel p-3 sm:right-4 sm:bottom-4 sm:left-auto sm:max-w-sm">
      {/* Was a blue-to-purple gradient square — gradient fills on thumbnails
          are on the handoff's Avoid list, and this one stood for nothing. */}
      <span className="flex size-9 shrink-0 items-center justify-center rounded-md border border-rule bg-subtle text-ink2">
        <Download className="size-4" />
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-xs font-medium text-foreground">Install BreakIQ</p>
        <p className="text-xs text-muted-foreground mt-0.5">
          {deferred
            ? 'Add to your homescreen for one-tap access during breaks.'
            : 'Tap Share, then "Add to Home Screen" to install.'}
        </p>
        {deferred && (
          <Button size="sm" className="mt-2" onClick={handleInstall}>
            <Download />
            Install
          </Button>
        )}
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={handleDismiss}
        aria-label="Dismiss install prompt"
        className="shrink-0"
      >
        <X />
      </Button>
    </div>
  );
}
