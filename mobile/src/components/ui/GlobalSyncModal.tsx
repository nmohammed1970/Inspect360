import React from 'react';
import { Alert } from 'react-native';
import SyncProgressModal from './SyncProgressModal';
import { useSync } from '../../contexts/SyncContext';

/** Staff-only offline sync progress. Tenants never see this. */
export default function GlobalSyncModal() {
  const { offlineSyncEnabled, showSyncModal, setShowSyncModal, syncProgress, isSyncing, triggerSync, sendWithoutMissingPhotos } = useSync();

  if (!offlineSyncEnabled) return null;

  const run = (action: () => Promise<void>) => () => {
    action().catch((error: any) =>
      Alert.alert('Not sent', error?.message === 'Not online' ? "You're offline. It will send when you're back online." : 'Please try again.'),
    );
  };

  return (
    <SyncProgressModal
      visible={showSyncModal}
      progress={syncProgress}
      onClose={() => setShowSyncModal(false)}
      busy={isSyncing}
      onRetry={run(triggerSync)}
      onSendWithoutMissing={run(sendWithoutMissingPhotos)}
    />
  );
}
