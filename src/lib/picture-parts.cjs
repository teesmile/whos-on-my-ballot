// Vercel turns our functions into CommonJS and doesn't let that load an ES module, which both of these are, except with a real
// import(). TypeScript would turn that into a require too, so it's written here, in a file it leaves alone.
module.exports = async () => {
  const [{ ImageResponse }, { ICON_SVG }] = await Promise.all([import('next/dist/compiled/@vercel/og/index.node.js'), import('../assets/mark.mjs')])
  return { ImageResponse, ICON_SVG }
}
