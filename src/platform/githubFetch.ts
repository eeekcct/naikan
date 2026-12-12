import {createGitHubFetch} from './githubFetchAdapter';

// Generic resolution (Web and tooling) never imports the Expo native transport.
export const nativeGitHubFetch = createGitHubFetch({kind: 'unverified'});
