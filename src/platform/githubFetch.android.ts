import {requireOptionalNativeModule} from 'expo';
import {GitHubError, type GitHubRequest} from '../core/githubTransport';
import {createAndroidGitHubBackend, type AndroidGitHubModule} from './androidGitHubNetwork';
import {createGitHubFetch, type GitHubFetchBackend} from './githubFetchAdapter';

let backend: ReturnType<typeof createAndroidGitHubBackend> | undefined;
function fetchAndroid(url: string, request: GitHubRequest) {
  if (!backend) {
    const bridge = requireOptionalNativeModule<AndroidGitHubModule>('NaikanGitHubNetwork');
    if (!bridge) throw new GitHubError('unsupported');
    backend = createAndroidGitHubBackend(bridge);
  }
  return backend(url, request);
}

// Release-owned source gate. No runtime config, Expo Go or fetch fallback.
const releaseBackend: GitHubFetchBackend = {kind: 'unverified', fetch: fetchAndroid};
export const nativeGitHubFetch = createGitHubFetch(releaseBackend);
