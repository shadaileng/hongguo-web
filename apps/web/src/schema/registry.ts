import type { Component } from 'vue';
import ActionButton from '../components/ui/ActionButton.vue';
import BadgePill from '../components/ui/BadgePill.vue';
import CoverImage from '../components/ui/CoverImage.vue';
import DataTable from '../components/ui/DataTable.vue';
import CodeEditor from '../components/ui/CodeEditor.vue';
import DramaCard from '../components/ui/DramaCard.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import EpisodeGrid from '../components/ui/EpisodeGrid.vue';
import GridBlock from '../components/ui/GridBlock.vue';
import HeadingText from '../components/ui/HeadingText.vue';
import HeroBlock from '../components/ui/HeroBlock.vue';
import HistoryTimeline from '../components/ui/HistoryTimeline.vue';
import PageShell from '../components/ui/PageShell.vue';
import PaginationBar from '../components/ui/PaginationBar.vue';
import ParagraphText from '../components/ui/ParagraphText.vue';
import RowBlock from '../components/ui/RowBlock.vue';
import SearchBox from '../components/ui/SearchBox.vue';
import SectionBlock from '../components/ui/SectionBlock.vue';
import SegmentedControl from '../components/ui/SegmentedControl.vue';
import SelectField from '../components/ui/SelectField.vue';
import StackBlock from '../components/ui/StackBlock.vue';
import TabBar from '../components/ui/TabBar.vue';
import TagList from '../components/ui/TagList.vue';
import TextField from '../components/ui/TextField.vue';
import ToggleField from '../components/ui/ToggleField.vue';
import UnknownBlock from '../components/ui/UnknownBlock.vue';
import VideoPlayer from '../components/ui/VideoPlayer.vue';

/** Schema `type` → Vue component. Adding a UI primitive is a one-line change. */
export const componentRegistry: Record<string, Component> = {
  page: PageShell,
  section: SectionBlock,
  grid: GridBlock,
  row: RowBlock,
  stack: StackBlock,
  hero: HeroBlock,
  'history-timeline': HistoryTimeline,
  'tab-bar': TabBar,
  heading: HeadingText,
  text: ParagraphText,
  badge: BadgePill,
  'tag-list': TagList,
  cover: CoverImage,
  'code-editor': CodeEditor,
  'data-table': DataTable,
  'drama-card': DramaCard,
  'episode-grid': EpisodeGrid,
  'video-player': VideoPlayer,
  pagination: PaginationBar,
  empty: EmptyState,
  'search-box': SearchBox,
  button: ActionButton,
  select: SelectField,
  segmented: SegmentedControl,
  'text-field': TextField,
  toggle: ToggleField,
  unknown: UnknownBlock,
};
