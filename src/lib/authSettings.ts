// Match the existing deployment's eight-digit form. Override if Auth's OTP setting changes.
const configured = Number(import.meta.env?.VITE_AUTH_EMAIL_OTP_LENGTH || 8);
export const EMAIL_OTP_LENGTH = Number.isInteger(configured) && configured >= 6 && configured <= 10 ? configured : 8;
