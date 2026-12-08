import { useMutation } from "@tanstack/react-query";
import Constants from "expo-constants";
import * as WebBrowser from "expo-web-browser";
import { Linking } from "react-native";

import {
  SettingsError,
  SettingsPage,
  SettingsRow,
} from "@/settings/components";
import { FieldGroup } from "@/settings/field-group";

export default function HelpSettings() {
  const open = useMutation({
    mutationFn: async (url: string) => {
      if (url.startsWith("mailto:")) await Linking.openURL(url);
      else await WebBrowser.openBrowserAsync(url);
    },
  });
  return (
    <SettingsPage title="Help & about">
      <FieldGroup.Section>
        <SettingsRow
          title="Report a problem"
          onPress={() =>
            open.mutate("https://github.com/aliaunas08-art/anarlog/issues")
          }
        />
        <SettingsError error={open.error} />
      </FieldGroup.Section>
      <FieldGroup.Section>
        <SettingsRow
          title="Privacy policy"
          onPress={() =>
            open.mutate("https://aliaunas08-art.github.io/anarlog/privacy.html")
          }
        />
        <SettingsRow
          title="Version"
          value={Constants.expoConfig?.version ?? "Unknown"}
        />
      </FieldGroup.Section>
    </SettingsPage>
  );
}
