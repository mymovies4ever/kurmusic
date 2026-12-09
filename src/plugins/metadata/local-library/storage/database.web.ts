import { ok, type AsyncResult } from '@shared/types/result';
import type { LocalTrack } from '../types';

export interface SearchResult {
	readonly tracks: LocalTrack[];
	readonly totalCount: number;
}

export async function initializeDatabase(): AsyncResult<void, Error> {
	return ok(undefined);
}

export async function closeDatabase(): AsyncResult<void, Error> {
	return ok(undefined);
}

export async function indexTrack(_track: LocalTrack): AsyncResult<void, Error> {
	return ok(undefined);
}

export async function indexTracks(_tracks: LocalTrack[]): AsyncResult<void, Error> {
	return ok(undefined);
}

export async function removeTrack(_trackId: string): AsyncResult<void, Error> {
	return ok(undefined);
}

export async function removeTracksForFolder(_folderUri: string): AsyncResult<void, Error> {
	return ok(undefined);
}

export async function searchTracks(
	_query: string,
	_limit?: number
): AsyncResult<SearchResult, Error> {
	return ok({ tracks: [], totalCount: 0 });
}

export async function getTrackCount(): AsyncResult<number, Error> {
	return ok(0);
}

export async function getAllTracks(): AsyncResult<LocalTrack[], Error> {
	return ok([]);
}

export async function clearDatabase(): AsyncResult<void, Error> {
	return ok(undefined);
}
