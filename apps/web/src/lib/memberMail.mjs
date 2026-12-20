// Member @interplanetaryfund.com mailbox (Premium + $1 add-on, or Unlimited
// included). The server decides access; this module only validates shapes.
// Compose queues to the server outbox -- a queued message has NOT been sent
// until an outbound provider is verified and the dispatcher runs.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function readMemberMailAccess(client) {
  const { data, error } = await client.rpc("ifund_member_mail_access");
  if (error || !data || typeof data !== "object" || Array.isArray(data) ||
      typeof data.allowed !== "boolean")
    throw new Error("Mailbox access could not be verified.");
  return data;
}

export async function loadMemberMail(client) {
  const { data, error } = await client.rpc("ifund_member_mail_list");
  if (error || !data || data.ok !== true ||
      !Array.isArray(data.messages) || !Array.isArray(data.outbox) ||
      data.messages.some(m => !UUID.test(m?.id || "")) ||
      data.outbox.some(m => !UUID.test(m?.id || "") ||
        !["queued", "sending", "sent", "failed", "cancelled"].includes(m?.status)))
    throw new Error("Your mailbox could not be verified. Please try again.");
  return data;
}

export async function setMemberMailRead(client, messageId, read) {
  if (!UUID.test(messageId || "")) throw new Error("Invalid message.");
  const { data, error } = await client.rpc("ifund_member_mail_set_read", {
    p_message: messageId, p_read: read === true,
  });
  if (error || data !== true) throw new Error("Could not update this message.");
  return true;
}

export async function composeMemberMail(client, { to, subject, body, inReplyTo = null, idempotencyKey }) {
  if (!/^[A-Za-z0-9_-]{16,100}$/.test(idempotencyKey || ""))
    throw new Error("Compose could not be prepared safely. Reload and try again.");
  if (inReplyTo !== null && !UUID.test(inReplyTo))
    throw new Error("Reply target is invalid.");
  const { data, error } = await client.rpc("ifund_member_mail_compose", {
    p_to: String(to || "").trim(),
    p_subject: String(subject || "").trim(),
    p_body: String(body || ""),
    p_in_reply_to: inReplyTo,
    p_idempotency_key: idempotencyKey,
  });
  if (error || !data || data.ok !== true || !UUID.test(data.id || "") ||
      !["queued", "sending", "sent"].includes(data.status))
    throw new Error(error?.message || "Your message could not be queued.");
  return data;
}

export async function cancelMemberMail(client, messageId) {
  if (!UUID.test(messageId || "")) throw new Error("Invalid message.");
  const { data, error } = await client.rpc("ifund_member_mail_cancel", { p_id: messageId });
  if (error || data !== true) throw new Error("This queued message could not be cancelled.");
  return true;
}

// Business mail (support@ etc.): reply queues on the shared outbox as
// kind='business'; recipient/subject are derived server-side from the
// original message. Queued is not sent until dispatch is armed+proven.
export async function replyBusinessMail(client, { messageId, body, idempotencyKey }) {
  if (!UUID.test(messageId || "")) throw new Error("Invalid message.");
  if (!/^[A-Za-z0-9_-]{16,100}$/.test(idempotencyKey || ""))
    throw new Error("Reply could not be prepared safely. Reload and try again.");
  const { data, error } = await client.rpc("ifund_admin_mail_reply", {
    p_message: messageId, p_body: String(body || ""),
    p_idempotency_key: idempotencyKey,
  });
  if (error || !data || data.ok !== true || !UUID.test(data.id || "") ||
      !["queued", "sending", "sent"].includes(data.status))
    throw new Error(error?.message || "Your reply could not be queued.");
  return data;
}

export async function loadBusinessMailOutbox(client) {
  const { data, error } = await client.rpc("ifund_admin_mail_outbox_list");
  if (error || !Array.isArray(data) ||
      data.some(m => !UUID.test(m?.id || "") ||
        !["queued", "sending", "sent", "failed", "cancelled"].includes(m?.status)))
    throw new Error("Business mail outbox could not be verified.");
  return data;
}
