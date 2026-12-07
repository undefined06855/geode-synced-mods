import { $ } from "bun";
import * as fs from "fs/promises";
import * as unzipper from "unzipper";
import * as os from "os";
import pmap from "p-map";

/**
 * @param {string} url
 */
function fetchGeode(url) {
    return fetch(url, {
        headers: { Authorization: `Bearer ${process.env["GEODE_API_KEY"]}` },
    });
}

/**
 * @param {any} json
 * @returns {Promise<[unknown, string, string, string] | undefined>}
 */
async function findMatchesFor(json) {
    let regex = /^(https?:\/\/[^\/]+)\/([^\/]+)\/([^\/]+)/;
    let matches = regex.exec(json.direct_download_link);
    if (matches) {
        // @ts-ignore
        return matches;
    }

    let res = await fetchGeode(`https://api.geode-sdk.org/v1/mods/${json.id}`);
    /** @type {any} */
    let furtherJson = await res.json();
    if (furtherJson.error != "") {
        console.warn(`Error when fetching further JSON for mod ${json.id}: ${furtherJson.error}`);
        return;
    }

    matches = regex.exec(json.repository ?? json.links.source);
    // @ts-ignore
    return matches;
}

/**
 * @param {string} id
 * @param {string} dir
 */
async function fetchOneMod(id, dir) {
    console.log(`Fetching ${id}...`);
    console.time(id);
    let res = await fetchGeode(`https://api.geode-sdk.org/v1/mods/${id}/versions/latest`);

    /** @type {any} */
    let json = await res.json();
    if (json.error != "") {
        console.warn(`Error when fetching ${id}:`);
        console.warn(json.error);
        return;
    }

    json = json.payload;

    let dataFile = Bun.file(`${dir}/data/${id}.json`);
    dataFile.write(JSON.stringify(json, null, 4));

    let matches = await findMatchesFor(json);
    if (!matches) {
        console.warn(`Failed to match a valid download link for ${id}, skipping...`);
        return;
    }

    if (!(await fetch(`${matches[1]}/${matches[2]}/${matches[3]}.git`)).ok) {
        console.warn(`URL for Git repo is invalid: ${matches[1]}/${matches[2]}/${matches[3]}.git, skipping...`);
        return;
    }

    let output = "";
    try {
        output = await $`git ls-remote --symref ${matches[1]}/${matches[2]}/${matches[3]}.git HEAD`.text();
    } catch(err) {
        console.warn("Error when fetching remote, skipping:")
        // @ts-ignore
        console.warn(err.stderr.toString());
        return;
    }

    /*
    $ git ls-remote --symref https://github.com/undefined06855/Icon-Ninja.git HEAD
    ref: refs/heads/main    HEAD
    4d2f53b639a49bd37ded306d87c17d2589a31c8b        HEAD
    */

    let ref = output.split("\n").find(line => line.startsWith("ref: "));
    if (!ref) {
        console.warn("Invalid Git output, skipping:");
        console.warn(output);
        return;
    }

    let split = ref.split(/\s/);
    if (!split[1]) {
        console.warn("Invalid Git output, skipping:");
        console.warn(split);
        return;
    }

    // https://github.com/undefined06855/Icon-Ninja/archive/refs/heads/main.zip
    let zipRes = await fetch(`${matches[1]}/${matches[2]}/${matches[3]}/archive/${split[1]}.zip`);
    if (!zipRes.ok) {
        console.warn(`Result from repo ZIP was not okay, skipping... (${zipRes.status} ${zipRes.statusText})`);
        console.warn(`(after fetching ${matches[1]}/${matches[2]}/${matches[3]}/archive/${split[1]}.zip)`);
        return;
    }

    let zip = Bun.file(`${dir}/${id}-source.zip`);
    await zip.write(await zipRes.arrayBuffer());

    // @ts-ignore
    let directory = await unzipper.Open.file(zip.name);
    await directory.extract({ path: `${dir}/temp/${id}` });
    await zip.unlink();

    // now we need to move everything one directory up
    // from `${dir}/temp/${id}/???` to `${dir}/mods/${id}`

    let dirs = await fs.readdir(`${dir}/temp/${id}`);
    if (dirs.length != 1) {
        console.warn("Unknown amount of top-level folders in zip, skipping...");
        console.warn(dirs);
        return;
    }

    await fs.rename(`${dir}/temp/${id}/${dirs[0]}`, `${dir}/mods/${id}`);
    await fs.rm(`${dir}/temp/${id}`, { recursive: true });

    let ext = Bun.file(`${dir}/data/${id}.ext.json`);
    let extData = {
        downloaded_from: zipRes.url,
        main_ref: split[1],
        remote: output,
        repo_site: matches[1],
        username: matches[2],
        repo: matches[3],
    };

    await ext.write(JSON.stringify(extData, null, 4));

    console.timeEnd(id);
}

/**
 * @param {string} dir
 */
async function deleteBlacklisted(dir) {
    if (await fs.exists(dir)) {
        await fs.rm(dir, { recursive: true });
    }

    await fs.mkdir(dir, { recursive: true });
    let notice = Bun.file(`${dir}/README.md`);
    await notice.write(`
The blacklisted directory:
    - ${dir}
was removed here!
    `);
}

async function fetchAllMods() {
    console.log("Fetching all mods...");

    if (await fs.exists("temp")) await fs.rm("temp", { recursive: true });
    let dir = await fs.mkdtemp(`${os.tmpdir()}/mods`);
    await fs.mkdir(`${dir}/mods`);
    await fs.mkdir(`${dir}/data`);
    await fs.mkdir(`${dir}/temp`);
    console.log(`Using directory "${dir}"`);

    let args = [];

    let total = Infinity;
    let fetched = 0;
    for (let page = 1; fetched < total; page++) {
        let res = await fetchGeode(`https://api.geode-sdk.org/v1/mods?page=${page}&per_page=100`);

        /** @type {any} */
        let json = await res.json();
        if (json.error != "") {
            console.warn("Error when fetching mods:");
            console.warn(json["error"]);
            return;
        }

        total = json.payload.count;
        fetched += json.payload.data.length;

        for (let mod of json.payload.data) {
            args.push([mod.id, dir]);
        }
    }

    // @ts-ignore
    await pmap(args, async args => fetchOneMod(...args), {
        concurrency: Number(process.env["MOD_SYNC_CONCURRENCY"] ?? 5),
    });

    if (await fs.exists("mods")) await fs.rm("mods", { recursive: true });
    await fs.rename(dir, "mods");
    await fs.rm("mods/temp", { recursive: true });

    // manual blacklist
    deleteBlacklisted("mods/mods/viper.middleclickscroll/MacCursors/Inkscape");
    deleteBlacklisted("mods/mods/rainixgd.geome3dash/library/incl/");
}

// !!
process.on("unhandledRejection", console.error);
process.on("uncaughtException", console.error);

let type = Bun.argv[2];

if (!type || type == "cron") {
    let schedule = process.env["MOD_SYNC_CRON"] ?? "0 0 * * *";
    Bun.cron(schedule, fetchAllMods);
    console.log(`Cron job scheduled on ${schedule}!`);
}

if (type == "now") {
    fetchAllMods();
}
