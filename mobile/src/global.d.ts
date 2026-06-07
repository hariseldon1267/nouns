// Ambient declarations so `tsc` understands the CSS imports the Expo template
// uses (Metro resolves these at bundle time; TypeScript needs the hint).
declare module "*.css"

declare module "*.module.css" {
  const classes: { readonly [key: string]: string }
  export default classes
}
