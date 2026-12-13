// Image HEALTHCHECK: the app must render its sign-in page and pass readiness.
const port = process.env.PORT || '4321'
for (const path of ['/auth/sign-in', '/healthz']) {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(5000)
  })
  if (response.status !== 200)
    throw new Error(`${path} returned ${response.status}`)
}
