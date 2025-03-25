import { CompressionMethod } from "@actions/cache/lib/internal/constants";
import * as core from "@actions/core";
import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";

import * as backend from "../src/custom/backend";

jest.mock("fs", () => {
    const actualFs = jest.requireActual("fs");
    return {
        ...actualFs,
        statSync: jest.fn(),
        createReadStream: jest.fn(),
        createWriteStream: jest.fn(),
        promises: {
            access: jest.fn(),
            readdir: jest.fn(),
            mkdir: jest.fn()
        }
    };
});

jest.mock("@actions/core");
jest.mock("@actions/cache/lib/internal/cacheUtils");
jest.mock("path");
jest.mock("crypto");

describe("backend", () => {
    const mockCacheBasePath = "/mock/cache/path";
    const mockRepository = "owner/repo";
    const mockPaths = ["path1", "path2"];
    const mockKey = "test-key";
    const mockArchivePath = "/mock/archive/path";
    const mockArchiveLocation = "/mock/archive/location";

    beforeEach(() => {
        process.env.FILESYSTEM_CACHE_PATH = mockCacheBasePath;
        process.env.GITHUB_REPOSITORY = mockRepository;
        jest.clearAllMocks();
    });

    describe("getCacheVersion", () => {
        it("should generate cache version with paths", () => {
            const mockHash = "mock-hash";
            (crypto.createHash as jest.Mock).mockReturnValue({
                update: jest.fn().mockReturnThis(),
                digest: jest.fn().mockReturnValue(mockHash)
            });

            const version = backend.getCacheVersion(mockPaths);

            expect(crypto.createHash).toHaveBeenCalledWith("sha256");
            expect(version).toBe(mockHash);
        });

        it("should include compression method in version", () => {
            const mockHash = "mock-hash";
            (crypto.createHash as jest.Mock).mockReturnValue({
                update: jest.fn().mockReturnThis(),
                digest: jest.fn().mockReturnValue(mockHash)
            });

            const version = backend.getCacheVersion(
                mockPaths,
                CompressionMethod.Gzip
            );

            expect(crypto.createHash).toHaveBeenCalledWith("sha256");
            expect(version).toBe(mockHash);
        });
    });

    describe("getCacheEntry", () => {
        it("should return empty cache entry when cache base path is not set", async () => {
            delete process.env.FILESYSTEM_CACHE_PATH;

            await expect(
                backend.getCacheEntry([mockKey], mockPaths, {
                    compressionMethod: CompressionMethod.Gzip,
                    enableCrossOsArchive: false
                })
            ).rejects.toThrow(
                "Environment variable FILESYSTEM_CACHE_PATH not set"
            );
        });

        it("should return empty cache entry when cache directory does not exist", async () => {
            (fs.promises.access as jest.Mock).mockRejectedValueOnce(
                new Error("ENOENT")
            );

            const result = await backend.getCacheEntry([mockKey], mockPaths, {
                compressionMethod: CompressionMethod.Gzip,
                enableCrossOsArchive: false
            });

            expect(result).toEqual({});
        });

        it("should find and return cache entry when it exists", async () => {
            const mockStats = {
                mtime: new Date(),
                isFile: () => true
            };

            (path.join as jest.Mock).mockReturnValue(mockArchiveLocation);
            (fs.promises.access as jest.Mock).mockResolvedValueOnce(undefined);
            (fs.promises.readdir as jest.Mock).mockResolvedValueOnce([mockKey]);
            (fs.statSync as jest.Mock).mockReturnValueOnce(mockStats);

            const result = await backend.getCacheEntry([mockKey], mockPaths, {
                compressionMethod: CompressionMethod.Gzip,
                enableCrossOsArchive: false
            });

            expect(result).toEqual({
                cacheKey: mockKey,
                archiveLocation: expect.any(String)
            });
        });
    });

    describe("downloadCache", () => {
        it("should copy cache file from archive location to target path", async () => {
            const mockReadStream = {
                on: jest.fn(),
                pipe: jest.fn()
            };
            const mockWriteStream = {
                on: jest.fn().mockImplementation((event, callback) => {
                    if (event === "finish") callback();
                }),
                write: jest.fn()
            };

            (fs.createReadStream as jest.Mock).mockReturnValue(mockReadStream);
            (fs.createWriteStream as jest.Mock).mockReturnValue(
                mockWriteStream
            );

            await backend.downloadCache(mockArchiveLocation, mockArchivePath);

            expect(fs.createReadStream).toHaveBeenCalledWith(
                mockArchiveLocation
            );
            expect(fs.createWriteStream).toHaveBeenCalledWith(mockArchivePath);
            expect(mockReadStream.pipe).toHaveBeenCalledWith(mockWriteStream);
        });

        it("should handle errors during cache download", async () => {
            const error = new Error("Download failed");
            (fs.createReadStream as jest.Mock).mockImplementation(() => {
                throw error;
            });

            await expect(
                backend.downloadCache(mockArchiveLocation, mockArchivePath)
            ).rejects.toThrow(error);
        });
    });

    describe("saveCache", () => {
        it("should save cache file to destination path", async () => {
            const mockReadStream = {
                on: jest.fn(),
                pipe: jest.fn()
            };
            const mockWriteStream = {
                on: jest.fn().mockImplementation((event, callback) => {
                    if (event === "finish") callback();
                }),
                write: jest.fn()
            };

            (fs.createReadStream as jest.Mock).mockReturnValue(mockReadStream);
            (fs.createWriteStream as jest.Mock).mockReturnValue(
                mockWriteStream
            );
            (fs.promises.mkdir as jest.Mock).mockResolvedValueOnce(undefined);

            await backend.saveCache(mockKey, mockPaths, mockArchivePath, {
                compressionMethod: CompressionMethod.Gzip,
                enableCrossOsArchive: false,
                cacheSize: 100
            });

            expect(fs.promises.mkdir).toHaveBeenCalled();
            expect(fs.createReadStream).toHaveBeenCalledWith(mockArchivePath);
            expect(fs.createWriteStream).toHaveBeenCalled();
            expect(mockReadStream.pipe).toHaveBeenCalledWith(mockWriteStream);
        });

        it("should handle errors during cache save", async () => {
            const error = new Error("Save failed");
            (fs.promises.mkdir as jest.Mock).mockRejectedValueOnce(error);

            await expect(
                backend.saveCache(mockKey, mockPaths, mockArchivePath, {
                    compressionMethod: CompressionMethod.Gzip,
                    enableCrossOsArchive: false,
                    cacheSize: 100
                })
            ).rejects.toThrow(error);
        });
    });
});
