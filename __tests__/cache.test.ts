import * as utils from "@actions/cache/lib/internal/cacheUtils";
import { CompressionMethod } from "@actions/cache/lib/internal/constants";
import * as core from "@actions/core";

import * as backend from "../src/custom/backend";
import * as cache from "../src/custom/cache";

jest.mock("@actions/core");
jest.mock("@actions/cache/lib/internal/cacheUtils");
jest.mock("@actions/cache/lib/internal/tar");
jest.mock("../src/custom/backend");

describe("cache", () => {
    const mockPaths = ["path1", "path2"];
    const mockKey = "test-key";
    const mockRestoreKeys = ["test-"];
    const mockArchivePath = "/mock/archive/path";
    const mockCacheEntry = {
        cacheKey: mockKey,
        archiveLocation: "/mock/archive/location"
    };

    beforeEach(() => {
        jest.clearAllMocks();
    });

    describe("restoreCache", () => {
        it("should throw ValidationError when paths are empty", async () => {
            await expect(cache.restoreCache([], mockKey)).rejects.toThrow(
                cache.ValidationError
            );
        });

        it("should throw ValidationError when key is invalid", async () => {
            const invalidKey = "a".repeat(513); // Key longer than 512 characters
            await expect(
                cache.restoreCache(mockPaths, invalidKey)
            ).rejects.toThrow(cache.ValidationError);
        });

        it("should restore cache when entry exists", async () => {
            (backend.getCacheEntry as jest.Mock).mockResolvedValueOnce(
                mockCacheEntry
            );
            (backend.downloadCache as jest.Mock).mockResolvedValueOnce(
                undefined
            );
            (utils.getCompressionMethod as jest.Mock).mockResolvedValueOnce(
                CompressionMethod.Gzip
            );
            (utils.createTempDirectory as jest.Mock).mockResolvedValueOnce(
                "/mock/temp/dir"
            );
            (utils.getCacheFileName as jest.Mock).mockReturnValueOnce(
                "cache.tar.gz"
            );

            const result = await cache.restoreCache(
                mockPaths,
                mockKey,
                mockRestoreKeys
            );

            expect(result).toBe(mockKey);
            expect(backend.getCacheEntry).toHaveBeenCalled();
            expect(backend.downloadCache).toHaveBeenCalled();
        });

        it("should return undefined when no cache entry exists", async () => {
            (backend.getCacheEntry as jest.Mock).mockResolvedValueOnce({});

            const result = await cache.restoreCache(
                mockPaths,
                mockKey,
                mockRestoreKeys
            );

            expect(result).toBeUndefined();
        });

        it("should handle errors during cache restoration", async () => {
            const error = new Error("Restore failed");
            (backend.getCacheEntry as jest.Mock).mockRejectedValueOnce(error);

            const result = await cache.restoreCache(
                mockPaths,
                mockKey,
                mockRestoreKeys
            );

            expect(result).toBeUndefined();
            expect(core.warning).toHaveBeenCalledWith(
                `Failed to restore: ${error.message}`
            );
        });
    });

    describe("saveCache", () => {
        it("should throw ValidationError when paths are empty", async () => {
            await expect(cache.saveCache([], mockKey)).rejects.toThrow(
                cache.ValidationError
            );
        });

        it("should throw ValidationError when key is invalid", async () => {
            const invalidKey = "a".repeat(513); // Key longer than 512 characters
            await expect(
                cache.saveCache(mockPaths, invalidKey)
            ).rejects.toThrow(cache.ValidationError);
        });

        it("should save cache successfully", async () => {
            (utils.getCompressionMethod as jest.Mock).mockResolvedValueOnce(
                CompressionMethod.Gzip
            );
            (utils.resolvePaths as jest.Mock).mockResolvedValueOnce(mockPaths);
            (utils.createTempDirectory as jest.Mock).mockResolvedValueOnce(
                "/mock/temp/dir"
            );
            (utils.getCacheFileName as jest.Mock).mockReturnValueOnce(
                "cache.tar.gz"
            );
            (utils.getArchiveFileSizeInBytes as jest.Mock).mockReturnValueOnce(
                1024
            );
            (backend.saveCache as jest.Mock).mockResolvedValueOnce(undefined);

            const result = await cache.saveCache(mockPaths, mockKey);

            expect(result).toBe(1);
            expect(backend.saveCache).toHaveBeenCalled();
        });

        it("should handle errors during cache save", async () => {
            const error = new Error("Save failed");
            (utils.getCompressionMethod as jest.Mock).mockResolvedValueOnce(
                CompressionMethod.Gzip
            );
            (utils.resolvePaths as jest.Mock).mockResolvedValueOnce(mockPaths);
            (utils.createTempDirectory as jest.Mock).mockResolvedValueOnce(
                "/mock/temp/dir"
            );
            (utils.getCacheFileName as jest.Mock).mockReturnValueOnce(
                "cache.tar.gz"
            );
            (backend.saveCache as jest.Mock).mockRejectedValueOnce(error);

            const result = await cache.saveCache(mockPaths, mockKey);

            expect(result).toBe(-1);
            expect(core.warning).toHaveBeenCalledWith(
                `Failed to save: ${error.message}`
            );
        });
    });
});
