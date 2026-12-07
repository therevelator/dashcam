/** VisionCamera vrea o cale de fișier, nu un URL file:// */
export const toPath = (uri: string) => decodeURI(uri.replace(/^file:\/\//, ''))
export const toUri = (path: string) => (path.startsWith('file://') ? path : `file://${path}`)
