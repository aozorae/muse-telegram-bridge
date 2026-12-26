-- Telegram bot IDs are positive. This internal channel has no token or webhook.
INSERT INTO channels(id, username, connected) VALUES(-1, 'EdgeChat', 0);
CREATE UNIQUE INDEX edgechat_assistant ON muses(bot_id) WHERE bot_id=-1;
ALTER TABLE jobs ADD COLUMN edge_instance TEXT;
CREATE UNIQUE INDEX edgechat_event ON jobs(edge_instance,chat_id,message_id)
  WHERE edge_instance IS NOT NULL;
