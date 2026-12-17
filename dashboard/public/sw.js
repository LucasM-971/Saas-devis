self.addEventListener('push', (event) => {
  const { title, body, quoteId, companyId } = event.data?.json() || {};
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title || 'Quottra', {
        body,
        icon: '/icon-192.png',
        data: { quoteId, companyId },
      }),
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        for (const client of clients) client.postMessage({ type: 'reply', companyId });
      }),
    ]),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { quoteId, companyId } = event.notification.data || {};
  const path =
    quoteId && companyId
      ? '/dashboard?' + new URLSearchParams({ reply: quoteId, company: companyId })
      : '/dashboard/settings?tab=notifications';
  event.waitUntil(self.clients.openWindow(path));
});
