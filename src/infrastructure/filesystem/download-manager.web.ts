import type { DownloadLocationMode } from '../../application/state/settings-store';
import type { Result } from '../../shared/types/result';
import { ok, err } from '../../shared/types/result';

export type DownloadProgressCallback = (progress: number) => void;

export interface DownloadResult {
	filePath: string;
	fileSize: number;
}

export interface InternalDownloadMetadataPayload {
	readonly trackId: string;
	readonly fileName: string;
	readonly title: string;
	readonly artistName: string;
	readonly albumName?: string;
	readonly albumId?: string;
	readonly sourcePlugin: string;
	readonly format: string;
	readonly artworkUrl?: string;
}

export interface InternalDownloadMetadataResult {
	readonly metadataFilePath: string;
	readonly artworkFilePath?: string;
}

export interface ExternalDownloadConfig {
	readonly mode: DownloadLocationMode;
	readonly customDirectoryUri?: string | null;
	readonly customDirectoryName?: string | null;
}

export interface ExternalDownloadResult {
	readonly filePath: string;
	readonly directoryName: string;
}

function getSafeFileName(name: string): string {
	return name
		.replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, 120);
}

function resolveWebFetchUrl(url: string): string {
	if (/^https?:\/\/([^/]+\.)?(saavncdn|jiosaavn)\.com\//i.test(url)) {
		return `/api/stream?url=${encodeURIComponent(url)}`;
	}
	return url;
}

export async function getDownloadsDirectory(): Promise<string> {
	return 'browser-downloads://';
}

export function getDownloadFilePath(
	trackId: string,
	displayName: string,
	format: string = 'm4a'
): string {
	return `browser-downloads://${encodeURIComponent(trackId)}/${getSafeFileName(displayName)}.${format}`;
}

export async function downloadAudioFile(
	url: string,
	trackId: string,
	displayName: string,
	onProgress?: DownloadProgressCallback,
	_headers?: Record<string, string>,
	format: string = 'm4a'
): Promise<Result<DownloadResult, Error>> {
	if (typeof window === 'undefined' || typeof document === 'undefined') {
		return err(new Error('Downloads are only supported in a browser window'));
	}

	try {
		onProgress?.(10);
		const fetchUrl = resolveWebFetchUrl(url);
		const response = await fetch(fetchUrl);
		if (!response.ok) {
			return err(new Error(`Download failed with status ${response.status}`));
		}

		const blob = await response.blob();
		onProgress?.(90);

		const fileName = `${getSafeFileName(displayName) || 'track'}.${format}`;
		const objectUrl = URL.createObjectURL(blob);
		const link = document.createElement('a');
		link.href = objectUrl;
		link.download = fileName;
		link.style.display = 'none';
		document.body.appendChild(link);
		link.click();
		document.body.removeChild(link);
		setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);

		onProgress?.(100);
		return ok({
			filePath: getDownloadFilePath(trackId, displayName, format),
			fileSize: blob.size,
		});
	} catch (error) {
		return err(
			error instanceof Error ? error : new Error(`Web download failed: ${String(error)}`)
		);
	}
}

export async function copyToDownloads(
	sourcePath: string,
	fileName: string
): Promise<Result<string, Error>> {
	return ok(`${sourcePath}/${fileName}`);
}

export async function copyDirectoryToDownloads(
	_sourcePath: string,
	fileName: string,
	_subdirectoryName: string
): Promise<Result<string, Error>> {
	return ok(`browser-downloads://${fileName}`);
}

export async function exportAudioToExternalDirectory(
	sourcePath: string,
	fileName: string,
	_config: ExternalDownloadConfig
): Promise<Result<ExternalDownloadResult, Error>> {
	return ok({ filePath: `${sourcePath}/${fileName}`, directoryName: 'Browser Downloads' });
}

export async function writeInternalDownloadMetadata(
	payload: InternalDownloadMetadataPayload
): Promise<InternalDownloadMetadataResult> {
	return {
		metadataFilePath: `browser-downloads://${encodeURIComponent(payload.trackId)}/meta.json`,
	};
}

export async function deleteDownloadDirectory(): Promise<Result<void, Error>> {
	return ok(undefined);
}

export async function deleteAudioFile(): Promise<Result<void, Error>> {
	return ok(undefined);
}

export async function deleteInternalDownloadBundle(): Promise<Result<void, Error>> {
	return ok(undefined);
}

export async function getFileInfo(): Promise<{ exists: boolean; size?: number }> {
	return { exists: true };
}

export async function getDownloadedFilesSize(): Promise<number> {
	return 0;
}

export async function clearAllDownloads(): Promise<Result<void, Error>> {
	return ok(undefined);
}
