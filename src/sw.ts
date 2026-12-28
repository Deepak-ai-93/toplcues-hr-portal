import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst, NetworkOnly } from 'workbox-strategies';

interface SwPushEvent extends Event {
  data?: {
    json: () => unknown;
    text: () => string;
  };
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SwNotificationEvent extends Event {
  notification: Notification;
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SwExtendableMessageEvent extends Event {
  data?: { type?: string };
}

interface SwGlobalScope {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
  skipWaiting: () => Promise<void>;
  registration: ServiceWorkerRegistration;
  clients: {
    matchAll: (options?: { type?: string; includeUncontrolled?: boolean }) => Promise<Array<{ focus?: () => Promise<unknown> }>>;
    openWindow: (url: string) => Promise<unknown>;
  };
  addEventListener: {
    (type: 'message', listener: (event: SwExtendableMessageEvent) => void): void;
    (type: 'install', listener: () => void): void;
    (type: 'push', listener: (event: SwPushEvent) => void): void;
    (type: 'notificationclick', listener: (event: SwNotificationEvent) => void): void;
  };
}

declare const self: SwGlobalScope;

self.addEventListener('install', () => {
  void self.skipWaiting();
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
  }
});

clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

// Never cache Supabase Auth, REST/RPC, or Storage signed URLs
registerRoute(
  ({ url }) => url.hostname.endsWith('.supabase.co'),
  new NetworkOnly()
);

// Cache Topclues WorkTime face-api model weights after first load (fast offline boot)
registerRoute(
  ({ url }) => url.pathname.startsWith('/models/'),
  new CacheFirst({
    cacheName: 'worktime-face-models',
  })
);

// SPA navigation: prefer fresh network HTML so chunk hashes never go stale; fall back to precached index.html offline
const navigationNetworkFirst = new NetworkFirst({
  cacheName: 'pages-navigation',
  networkTimeoutSeconds: 4,
});

// Standalone HR Hero game at /game (must never fall back to SPA index.html)
const GAME_ROUTE_ALLOWLIST = [/^\/game(?:\/|\.html)?(?:\?|$)/];

registerRoute(
  new NavigationRoute(
    async (params) => {
      try {
        const response = await navigationNetworkFirst.handle(params);
        if (response) return response;
      } catch {
        // Fall through to precached game.html
      }
      const cached = await matchPrecache('/game.html');
      if (cached) return cached;
      return fetch('/game.html');
    },
    { allowlist: GAME_ROUTE_ALLOWLIST }
  )
);

registerRoute(
  new NavigationRoute(
    async (params) => {
      try {
        const response = await navigationNetworkFirst.handle(params);
        if (response) return response;
      } catch {
        // Fall through to precached index.html
      }
      const cached = await matchPrecache('/index.html');
      if (cached) return cached;
      return fetch('/index.html');
    },
    { denylist: GAME_ROUTE_ALLOWLIST }
  )
);

// Background Web Push handler
self.addEventListener('push', (event) => {
  let payload: { title?: string; body?: string; tag?: string; data?: Record<string, unknown> } = {};
  try {
    payload = event.data ? (event.data.json() as typeof payload) : {};
  } catch {
    payload = { title: 'Topclues HR', body: event.data?.text() || 'New notification' };
  }

  const title = payload.title || 'Topclues HR';
  const options: NotificationOptions = {
    body: payload.body || '',
    icon: '/icons/icon-192x192.png',
    badge: '/favicon-64.png',
    tag: payload.tag || 'topclues-hr-notification',
    data: payload.data || { url: '/' },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = String((event.notification.data as { url?: string } | undefined)?.url || '/');

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client && client.focus) {
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
