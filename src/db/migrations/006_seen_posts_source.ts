export const sql = `
  CREATE TABLE seen_posts_new (
    guild_id TEXT NOT NULL,
    source TEXT NOT NULL,
    post_id TEXT NOT NULL,
    seen_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (guild_id, source, post_id)
  );

  INSERT INTO seen_posts_new (guild_id, source, post_id, seen_at)
  SELECT guild_id, 'steam-api', post_id, seen_at FROM seen_posts;

  DROP TABLE seen_posts;
  ALTER TABLE seen_posts_new RENAME TO seen_posts;
`;
