import * as utils from "@actions/cache/lib/internal/cacheUtils";
import { CompressionMethod } from "@actions/cache/lib/internal/constants";
import { DownloadOptions } from "@actions/cache/lib/options";
import * as core from "@actions/core";
import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";

export interface ArtifactCacheEntry {
    cacheKey?: string;
    scope?: string;
    cacheVersion?: string;
    creationTime?: string;
    archiveLocation?: string;
}

const versionSalt = "1.0";

function getCacheBasePath(): string | undefined {
    return process.env.FILESYSTEM_CACHE_PATH;
}

export function getCacheVersion(
    paths: string[],
    compressionMethod?: CompressionMethod,
    enableCrossOsArchive = false
): string {
    // don't pass changes upstream
    const components = paths.slice();

    // Add compression method to cache version to restore
    // compressed cache as per compression method
    if (compressionMethod) {
        components.push(compressionMethod);
    }

    // Only check for windows platforms if enableCrossOsArchive is false
    if (process.platform === "win32" && !enableCrossOsArchive) {
        components.push("windows-only");
    }

    // Add salt to cache version to support breaking changes in cache entry
    components.push(versionSalt);

    return crypto
        .createHash("sha256")
        .update(components.join("|"))
        .digest("hex");
}

function getFilesystemPrefix(
    paths: string[],
    { compressionMethod, enableCrossOsArchive }
): string {
    const repository = process.env.GITHUB_REPOSITORY;
    if (!repository) {
        throw new Error("Environment variable GITHUB_REPOSITORY not set");
    }

    if (!getCacheBasePath()) {
        throw new Error("Environment variable FILESYSTEM_CACHE_PATH not set");
    }

    const version = getCacheVersion(
        paths,
        compressionMethod,
        enableCrossOsArchive
    );

    return path.join(getCacheBasePath()!, repository, version);
}

export async function getCacheEntry(
    keys,
    paths,
    { compressionMethod, enableCrossOsArchive }
) {
    if (!getCacheBasePath()) {
        throw new Error("Environment variable FILESYSTEM_CACHE_PATH not set");
    }

    const cacheEntry: ArtifactCacheEntry = {};

    // Ensure the directory exists
    try {
        await fs.promises.access(getCacheBasePath()!);
    } catch {
        return cacheEntry;
    }

    // Find the most recent key matching one of the restoreKeys prefixes
    for (const restoreKey of keys) {
        const fsPrefix = getFilesystemPrefix(paths, {
            compressionMethod,
            enableCrossOsArchive
        });

        const cacheDir = path.join(fsPrefix);

        try {
            // Ensure the directory exists
            await fs.promises.access(cacheDir);

            // Look for files matching the restore key
            let files: { name: string; path: string; stats: fs.Stats }[] = [];
            try {
                const dirEntries = await fs.promises.readdir(cacheDir);
                files = dirEntries
                    .filter(file => file.startsWith(restoreKey))
                    .map(file => ({
                        name: file,
                        path: path.join(cacheDir, file),
                        stats: fs.statSync(path.join(cacheDir, file))
                    }));
            } catch (error: unknown) {
                // Directory might not exist yet, which is fine
                const err = error as { code?: string };
                if (err.code !== "ENOENT") {
                    throw error;
                }
            }

            if (files.length > 0) {
                // Sort files by modified time in descending order
                const sortedFiles = files.sort(
                    (a, b) => b.stats.mtime.getTime() - a.stats.mtime.getTime()
                );

                const latestFile = sortedFiles[0];
                cacheEntry.cacheKey = latestFile.name;
                cacheEntry.archiveLocation = latestFile.path;
                return cacheEntry;
            }
        } catch (error) {
            console.error(
                `Error listing files with prefix ${restoreKey} in directory ${cacheDir}:`,
                error
            );
        }
    }

    return cacheEntry; // No keys found
}

export async function downloadCache(
    archiveLocation: string,
    archivePath: string,
    options?: DownloadOptions
): Promise<void> {
    // Simply copy the file from the archive location to the target path
    try {
        core.info(`Copying cache from ${archiveLocation} to ${archivePath}`);

        // Create directory for archivePath if it doesn't exist
        await fs.promises.mkdir(path.dirname(archivePath), { recursive: true });

        // Create a read stream from the source file and a write stream to the target file
        const readStream = fs.createReadStream(archiveLocation);
        const writeStream = fs.createWriteStream(archivePath);

        // Return a promise that resolves when the copy is complete
        return new Promise((resolve, reject) => {
            readStream.on("error", reject);
            writeStream.on("error", reject);
            writeStream.on("finish", resolve);
            readStream.pipe(writeStream);
        });
    } catch (error: unknown) {
        core.error(`Error copying cache: ${(error as Error).message}`);
        throw error;
    }
}

export async function saveCache(
    key: string,
    paths: string[],
    archivePath: string,
    { compressionMethod, enableCrossOsArchive, cacheSize: archiveFileSize }
): Promise<void> {
    if (!getCacheBasePath()) {
        throw new Error("Environment variable FILESYSTEM_CACHE_PATH not set");
    }

    // Calculate the destination path
    const fsPrefix = getFilesystemPrefix(paths, {
        compressionMethod,
        enableCrossOsArchive
    });

    // Ensure the directory exists
    await fs.promises.mkdir(fsPrefix, { recursive: true });

    const destinationPath = path.join(fsPrefix, key);

    // Commit Cache
    const cacheSize = utils.getArchiveFileSizeInBytes(archivePath);
    core.info(
        `Cache Size: ~${Math.round(
            cacheSize / (1024 * 1024)
        )} MB (${cacheSize} B)`
    );

    core.info(`Saving cache from ${archivePath} to ${destinationPath}`);

    // Create a read stream from the source file and a write stream to the target file
    const readStream = fs.createReadStream(archivePath);
    const writeStream = fs.createWriteStream(destinationPath);

    // Return a promise that resolves when the copy is complete
    return new Promise((resolve, reject) => {
        readStream.on("error", reject);
        writeStream.on("error", reject);
        writeStream.on("finish", () => {
            core.info(`Cache saved successfully to ${destinationPath}`);
            resolve();
        });
        readStream.pipe(writeStream);
    });
}
