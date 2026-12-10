import { Notice, Screen } from '@/ui/primitives';

export default function NoConnection() {
  return <Screen title="Fixture"><Notice title="Offline fixture" detail="This build has no connection path." /></Screen>;
}