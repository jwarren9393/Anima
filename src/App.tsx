import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { HomeScreen } from './screens/HomeScreen'
import { ApiSettingsScreen } from './screens/ApiSettingsScreen'
import { BackupRestoreScreen } from './screens/BackupRestoreScreen'
import { CloudSyncScreen } from './screens/CloudSyncScreen'
import { SettingsScreen } from './screens/SettingsScreen'
import { SoloNewChatScreen } from './screens/SoloNewChatScreen'
import { GroupChatSetupScreen } from './screens/GroupChatSetupScreen'
import { ChatScreen } from './screens/ChatScreen'
import { CharactersScreen } from './screens/CharactersScreen'
import { CharacterEditScreen } from './screens/CharacterEditScreen'
import { PersonasScreen } from './screens/PersonasScreen'
import { PersonaEditScreen } from './screens/PersonaEditScreen'
import { LorebooksScreen } from './screens/LorebooksScreen'
import { LorebookEditScreen } from './screens/LorebookEditScreen'
import { CreationCenterScreen } from './screens/CreationCenterScreen'
import { CreationCenterAiSettingsScreen } from './screens/CreationCenterAiSettingsScreen'
import { WorkshopChatScreen } from './screens/WorkshopChatScreen'
import { SamplingSettingsScreen } from './screens/SamplingSettingsScreen'
import { GlobalChatPromptsScreen } from './screens/GlobalChatPromptsScreen'
import { CollaboratorSettingsScreen } from './screens/CollaboratorSettingsScreen'
import { CharacterBuildSettingsScreen } from './screens/CharacterBuildSettingsScreen'
import { MemorySettingsScreen } from './screens/MemorySettingsScreen'
import { LoreSettingsScreen } from './screens/LoreSettingsScreen'
import { AppearanceSettingsScreen } from './screens/AppearanceSettingsScreen'
import { ArchiveScreen } from './screens/ArchiveScreen'
import { DataFolderScreen } from './screens/DataFolderScreen'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<HomeScreen />} />
          <Route path="new/solo" element={<SoloNewChatScreen />} />
          <Route path="new/group" element={<GroupChatSetupScreen />} />
          <Route path="chat/:chatId" element={<ChatScreen />} />
          <Route path="settings" element={<SettingsScreen />} />
          <Route path="settings/api" element={<ApiSettingsScreen />} />
          <Route path="settings/backup" element={<BackupRestoreScreen />} />
          <Route path="settings/cloud-sync" element={<CloudSyncScreen />} />
          <Route path="settings/personas" element={<PersonasScreen />} />
          <Route
            path="settings/personas/:personaId"
            element={<PersonaEditScreen />}
          />
          <Route path="settings/characters" element={<CharactersScreen />} />
          <Route
            path="settings/characters/:characterId"
            element={<CharacterEditScreen />}
          />
          <Route path="settings/lore" element={<LoreSettingsScreen />} />
          <Route path="settings/lore/books" element={<LorebooksScreen />} />
          <Route
            path="settings/lore/:lorebookId"
            element={<LorebookEditScreen />}
          />
          <Route
            path="settings/creation-center"
            element={<CreationCenterScreen />}
          />
          <Route
            path="settings/creation-center/ai"
            element={<CreationCenterAiSettingsScreen />}
          />
          <Route
            path="settings/creation-center/:workshopId"
            element={<WorkshopChatScreen />}
          />
          <Route
            path="settings/sampling"
            element={<SamplingSettingsScreen />}
          />
          <Route
            path="settings/global-prompts"
            element={<GlobalChatPromptsScreen />}
          />
          <Route
            path="settings/collaborator"
            element={<CollaboratorSettingsScreen />}
          />
          <Route
            path="settings/character-builds"
            element={<CharacterBuildSettingsScreen />}
          />
          <Route
            path="settings/memory"
            element={<MemorySettingsScreen />}
          />
          <Route path="settings/data-folder" element={<DataFolderScreen />} />
          <Route path="settings/archive" element={<ArchiveScreen />} />
          <Route
            path="settings/appearance"
            element={<AppearanceSettingsScreen />}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
