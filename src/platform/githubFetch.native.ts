import {fetch} from 'expo/fetch';
import {createGitHubFetch} from './githubFetchAdapter';

// SDK 58 enforces manual redirects on iOS and Android, but its native response
// paths can accumulate bytes before JS attaches a reader. Do not dispatch until
// NET-01 (redirects, decoded byte limits, memory and cancellation) is satisfied.
export const nativeGitHubFetch = createGitHubFetch({kind: 'unverified', fetch});
