// Keep search engines off every copy of the site except the real one.
// The site is live at www.singerkitchens.com, so production deploys are indexable.
// Deploy previews and branch deploys stay noindex. Local builds (not on Netlify) are left alone.
const onNetlify = !!process.env.NETLIFY;
const noindexSite = onNetlify && process.env.CONTEXT !== "production";

export default { version: Date.now().toString(36), noindexSite };
