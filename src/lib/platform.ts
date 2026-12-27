/** Whether this is the desktop app. Decided when it is built, so the website carries none of the desktop's code. */
export const isDesktop = import.meta.env.MODE === 'desktop'

/** The desktop app brings its own files, so it has to be told where Orbyt is. In a browser, that is where the page came from. */
export const siteUrl: string = isDesktop && import.meta.env.PROD ? String(import.meta.env.VITE_SITE_URL).replace(/\/+$/, '') : window.location.origin
export const apiUrl = (path: string) => (isDesktop && import.meta.env.PROD ? siteUrl + path : path)
export const appVersion: string = import.meta.env.VITE_APP_VERSION
