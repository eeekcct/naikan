import { Redirect } from 'expo-router';

export function NotFoundRoute() {
  // Covers stale demo links and unknown URLs without exposing route listings.
  return <Redirect href="/connection" />;
}