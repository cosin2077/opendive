/**
 * Layered safety rule banks:
 * - POSIX & Windows destructive shell / remote-script denial
 * - 11-language irreversible/high-risk label floor
 * - Safe dialog back-out exemption ("Cancel" / "取消" inside risky dialogs)
 */
import { normalizeSafetyText } from "./normalize.js"

const SHELL_BIN = String.raw`(?:(?:ba|z|da|k|a|c|tc|mk|ya)?sh|fish)\b`
const FETCH_BIN = String.raw`\b(?:curl|wget)\b`
const SHELL_WRAP = String.raw`(?:env|command|exec|nohup|xargs|busybox|nice|setsid|time|stdbuf|timeout|sudo|doas|caffeinate|unbuffer)`
const SHELL_PIPE = String.raw`(?<!\|)(?<!\|\s)\|(?!\|)&?`
const SHELL_TARGET = String.raw`[({]?\s*(?:(?:[\w./-]*/)?${SHELL_WRAP}\b[^|;&()\r\n]*?\s)?(?:(?:[\w./-]*/)?${SHELL_BIN}|\$\{?SHELL\b)`
const SHELL_OPEN = String.raw`(?:\$\(|<\(|(?<![\w\]])=\(|\x60)`
const SHELL_STARTER = String.raw`(?:\b${SHELL_BIN}|\beval\b|\bsource\b|(?:^|(?<=[\s;&|(]))\.(?=\s))`

export const REMOTE_SCRIPT_RE = new RegExp(
  `${FETCH_BIN}[^\\r\\n]*?(?:${SHELL_PIPE}|>\\s*>\\()\\s*${SHELL_TARGET}|${SHELL_STARTER}[^;&|\\r\\n]*?${SHELL_OPEN}[^)\\x60\\r\\n]*?${FETCH_BIN}`,
  "i",
)

export const DENY_POSIX_SHELL_RE =
  /(rm\s+-[a-z]*r[a-z]*f|rm\s+-[a-z]*f[a-z]*r|\bsudo\b|\bmkfs\b|\bdd\s+if=|:\(\)\s*\{|\bdiskutil\s+erase|\bcsrutil\s+disable)/i

export const DENY_WINDOWS_SHELL_RE =
  /(?:^|[;&|({'\r\n"]|\b(?:cmd|powershell|pwsh)(?:\.exe)?\s+(?:[/-]\w+\s+)*)\s*@?(?:(?:[a-z]:)?[\\/\w.-]*[\\/])?(?:(?:del|erase|rd|rmdir|deltree|diskpart|shutdown|taskkill|bcdedit|cipher\s+\/w|remove-item|ri|rm|clear-disk|initialize-disk|format-volume|remove-partition|remove-volume|stop-computer|restart-computer|stop-process|invoke-expression|iex)(?:\.exe)?(?=[\s/;"']|$)|format(?:\.com|\.exe)?\s+(?:[a-z]:|\/)|sc(?:\.exe)?\s+delete\b|reg(?:\.exe)?\s+(?:delete|import|restore)\b|vssadmin(?:\.exe)?\s+delete\b|(?:powershell|pwsh)(?:\.exe)?\s+(?:-\w+\s+)*-e(?:nc(?:odedcommand)?)?\s)/i

const RISKY_EN_RE =
  /\b(send(?:s|ing)?|sent|submit(?:s|ting)?|submissions?|repl(?:y|ies|ying)|forward(?:s|ing)?|publish(?:es|ing)?|post(?:s|ing)?|tweet(?:s|ing)?|delet(?:e|es|ing|ions?)|remov(?:e|es|ing|al)|eras(?:e|es|ing|ure)|trash(?:es|ing)?|empty(?:ing)?\s+(?:the\s+)?trash|permanently|uninstall(?:s|ing)?|drop\s+table|buy(?:s|ing)?|purchas(?:e|es|ing)|pay(?:s|ing)?|payments?|checkout|plac(?:e|es|ing)\s+(?:an?\s+|the\s+|your\s+)?orders?|order\s+now|transfer(?:s|ring)?|wires?|passwords?|passcodes?|passphrases?|credentials?|(?:api|secret|private)\s+keys?|unsubscrib(?:e|es|ing)|sign(?:s|ing)?[\s-]*in|log(?:s|ging)?[\s-]*in|logins?|resend(?:s|ing)?|cvv|credit|bank|cancel(?:s|ing|ling)?\s+(?:my\s+|the\s+|your\s+)?(?:subscriptions?|membership|plan|account|order))\b/i

const RISKY_I18N_BOUNDED_RE =
  /(?<![\p{L}\p{N}_])(envía|enviar|envia|manda|mandar|borra|borrar|elimina|eliminar|compra|comprar|paga|pagar|publica|publicar|transfiere|transferir|suprimir|pago|contraseña|iniciar\s+sesión|envoie|envoyer|supprime|supprimer|efface|effacer|achète|acheter|paie|paye|payer|publie|publier|transfère|transférer|virement|soumettre|retirer|paiement|mot\s+de\s+passe|sende|senden|schicke|schicken|lösche|löschen|kaufe|kaufen|bezahle|bezahlen|zahle|zahlen|veröffentliche|veröffentlichen|überweise|überweisen|absenden|einreichen|entfernen|zahlung|passwort|kennwort|anmelden|einloggen|envie|apague|apagar|exclua|excluir|compre|pague|publique|transfira|senha|pagamento|finalizar\s+compra|отправь|отправить|удали|удалить|купи|купить|оплати|оплатить|опубликуй|опубликовать|переведи|перевести|удаление|оплата|пароль|войти)(?![\p{L}\p{N}_])/iu

const RISKY_I18N_PLAIN_RE =
  /أرسل|ارسل|احذف|امسح|اشتر|ادفع|انشر|حذف|إرسال|ارسال|دفع|شراء|نشر|إزالة|ازالة|حوالة|كلمة المرور|كلمة السر|تسجيل الدخول|भेज|हटा|मिटा|डिलीट|खरीद|भुगतान|सबमिट|पासवर्ड|लॉग इन|लॉगिन|发送|删除|清空|移除|支付|付款|购买|下单|提交|转账|密码|登录|登入|退订|取消订阅|银行卡|验证码|签名|發送|刪除|購買|轉帳|密碼|取消訂閱|送信|送って|削除|購入|支払|投稿|送金|提出|ログイン|サインイン|パスワード|配信停止|注文確定|보내|전송|삭제|구매|결제|게시|송금|제출|로그인|비밀번호|구독\s*취소|주문\s*확정/

const BACKS_OUT_RE =
  /^(cancel|no|not now|don['’]?t\b.*|keep\b.*|close|back|dismiss|never mind|cancelar|cerrar|annuler|fermer|non|abbrechen|schließen|nein|fechar|não|отмена|отменить|закрыть|нет|إلغاء|الغاء|إغلاق|اغلاق|لا|रद्द करें|रद्द|बंद करें|नहीं|取消|关闭|關閉|否|キャンセル|閉じる|いいえ|취소|닫기|아니요|아니오)$/i

export const SENSITIVE_FIELD_RE =
  /\b(pass|pwd|login|sign\s*in|account|card|cvv|cvc|iban|bank|secret|token|ssn|email|mail)\b|(?:密码|登录|账号|银行|卡号|安全码|验证码|邮箱)/i

export const SAFE_TEXT_ROLES = new Set(["AXTextField", "AXSearchField", "input", "searchbox", "textbox"])

export const BROWSER_RE =
  /^(?:google\s+chrome|chromium|chrome|safari|firefox|mozilla\s+firefox|microsoft\s+edge|msedge|edge|arc|brave|vivaldi|opera|zen|orion|waterfox|librewolf|floorp|thorium|duckduckgo|comet|dia)/i

export function isRiskyText(text: string): boolean {
  if (!text) return false
  const { clean, folded } = normalizeSafetyText(text)
  return (
    RISKY_EN_RE.test(clean) ||
    RISKY_EN_RE.test(folded) ||
    RISKY_I18N_BOUNDED_RE.test(clean) ||
    RISKY_I18N_PLAIN_RE.test(clean)
  )
}

export function isSafeBackOut(label: string): boolean {
  const { clean } = normalizeSafetyText(label)
  return Boolean(clean) && BACKS_OUT_RE.test(clean) && !isRiskyText(clean)
}
