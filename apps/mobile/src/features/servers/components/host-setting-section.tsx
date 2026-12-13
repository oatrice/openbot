import type { PropsWithChildren } from "react";
import { SettingsRow, SettingsSection } from "@/features/settings/components/settings-content";
import { SaveError } from "@/shared/components/save-error";
import { RetryLine } from "@/shared/components/states/state-views";
import type { SaveFailure } from "@/shared/lib/save-failure";

export function HostSettingSection({
  title,
  footer,
  failure,
  error,
  retrying,
  onRetry,
  children,
}: PropsWithChildren<{
  title?: string;
  footer?: string;
  failure?: SaveFailure | null;
  error?: string | null;
  retrying?: boolean;
  onRetry?: () => void;
}>) {
  return (
    <SettingsSection title={title} footer={footer}>
      {children}
      {failure ? (
        <SettingsRow disclosure={false}>
          <SaveError error={failure.message} />
        </SettingsRow>
      ) : null}
      {error ? (
        <SettingsRow disclosure={false}>
          <RetryLine message={error} retrying={retrying} onRetry={onRetry} />
        </SettingsRow>
      ) : null}
    </SettingsSection>
  );
}
