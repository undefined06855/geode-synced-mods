# Synced Mods

Creates a local clone of every Geode mod's source code on your computer! Requires Git installed in your PATH, as well as
the following environment variables set:

```env
GEODE_API_KEY=      # The login token of a Geode Index Staff (for direct download links for repos)
MOD_SYNC_CRON=0 0 * * *     # How often this will run.
MOD_SYNC_CONCURRENCY=5      # How many mods are downloaded at once
```

## Setup

1. Acquire an Index Staff's token, either by being one yourself or by hacking into the computer of one (not recommended)
1. Set the env vars above by creating a `.env` file
1. Install Git and clone this repo
1. Run `bun i` to install dependencies then `bun main` to start. Mods are synced automatically every day at midnight!

This program also has command line arguments! `bun main now` to run one iteration now, and `bun main cron` (default) to
schedule it to run at midnight.

---

This project was created using `bun init` in bun v1.4.3. [Bun](https://bun.com) is a fast all-in-one JavaScript runtime.
