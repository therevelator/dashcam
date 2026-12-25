/**
 * Din același cod ies două aplicații: IronGate Drive (dashcam de mașină) și IronGate Moto, pentru
 * motocicliști, care are doar modul Offroad. Se alege la compilare: EXPO_PUBLIC_VARIANT=moto
 * (numele, id-ul și iconița sunt în app.config.js). Fără variabilă iese IronGate Drive, neschimbată.
 */
export const MOTO = process.env.EXPO_PUBLIC_VARIANT === 'moto'

export const APP_NAME = MOTO ? 'IronGate Moto' : 'IronGate Drive'
