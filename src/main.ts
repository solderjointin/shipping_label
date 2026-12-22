import './styles.css';
import appLogoUrl from '../logo.png';
import {
  createFallbackProvider,
  downloadBlobFile,
  FsAccessProvider,
  loadDirectoryHandle,
  requestReadWritePermission,
  saveDirectoryHandle,
  supportsDirectoryPicker,
  type DirectoryProvider,
} from './directory';
import { normalizeLabelFilename, pdfFilenameFor } from './files';
import { createLabelElement, fitLabelText, waitForImages, type LabelRenderInput } from './label-view';
import { LogoStore } from './logo';
import { NewLabelForm, type NewLabelDraft } from './new-label-form';
import type { FileEntry, LabelData, LogoResolution, ParseResult } from './types';
import { parseLabelYaml, stringifyLabelYaml, TEMPLATE_YAML } from './yaml';

type EditorMode = 'empty' | 'yaml' | 'new';

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}

function createElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: string }).name === 'AbortError';
}

const brandLogo = byId<HTMLImageElement>('brand-logo');
const openFolderBtn = byId<HTMLButtonElement>('open-folder-btn');
const refreshBtn = byId<HTMLButtonElement>('refresh-btn');
const modeBadge = byId<HTMLSpanElement>('mode-badge');
const directoryName = byId<HTMLDivElement>('directory-name');
const newLabelBtn = byId<HTMLButtonElement>('new-label-btn');
const fileCount = byId<HTMLSpanElement>('file-count');
const fileList = byId<HTMLDivElement>('file-list');
const createTemplateBtn = byId<HTMLButtonElement>('create-template-btn');
const storageHint = byId<HTMLParagraphElement>('storage-hint');

const previewTitle = byId<HTMLHeadingElement>('preview-title');
const printBtn = byId<HTMLButtonElement>('print-btn');
const pdfBtn = byId<HTMLButtonElement>('pdf-btn');
const previewStage = byId<HTMLDivElement>('preview-stage');
const previewFrame = byId<HTMLDivElement>('preview-frame');
const previewScaler = byId<HTMLDivElement>('preview-scaler');
const previewHost = byId<HTMLDivElement>('preview-host');
const previewEmpty = byId<HTMLDivElement>('preview-empty');
const previewWarnings = byId<HTMLDivElement>('preview-warnings');

const editorTitle = byId<HTMLHeadingElement>('editor-title');
const dirtyBadge = byId<HTMLSpanElement>('dirty-badge');
const editorEmpty = byId<HTMLDivElement>('editor-empty');
const yamlView = byId<HTMLDivElement>('yaml-view');
const yamlFileLabel = byId<HTMLSpanElement>('yaml-file-label');
const saveState = byId<HTMLSpanElement>('save-state');
const yamlEditor = byId<HTMLTextAreaElement>('yaml-editor');
const yamlMessages = byId<HTMLDivElement>('yaml-messages');
const revertBtn = byId<HTMLButtonElement>('revert-btn');
const saveYamlBtn = byId<HTMLButtonElement>('save-yaml-btn');
const newLabelView = byId<HTMLDivElement>('new-label-view');

const fallbackInput = byId<HTMLInputElement>('fallback-directory-input');
const outputStage = byId<HTMLDivElement>('output-stage');
const toastRegion = byId<HTMLDivElement>('toast-region');

const logoStore = new LogoStore();

let provider: DirectoryProvider | null = null;
let pendingRestoreHandle: FileSystemDirectoryHandle | null = null;
let yamlFiles: FileEntry[] = [];
let imageFiles: FileEntry[] = [];
let selectedFile: string | null = null;
let savedContent = '';
let editorMode: EditorMode = 'empty';
let yamlParse: ParseResult | null = null;
let currentOutput: {
  data: LabelData;
  labelFilename: string | null;
} | null = null;
let renderSequence = 0;
let fileOpenSequence = 0;
let saving = false;
let exporting = false;

const newLabelForm = new NewLabelForm({
  onChange: (draft) => handleNewLabelDraftChange(draft),
  onCancel: () => void handleCancelNewLabel(),
  onSave: () => void handleSaveNewLabel(),
});
newLabelView.appendChild(newLabelForm.element);

function showToast(message: string, tone: 'info' | 'error' = 'info'): void {
  const toast = createElement('div', `toast ${tone}`, message);
  toastRegion.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('is-visible'));
  window.setTimeout(() => {
    toast.classList.remove('is-visible');
    window.setTimeout(() => toast.remove(), 250);
  }, 4200);
}

function isYamlDirty(): boolean {
  return editorMode === 'yaml' && yamlEditor.value !== savedContent;
}

function isCurrentDirty(): boolean {
  if (editorMode === 'yaml') return isYamlDirty();
  if (editorMode === 'new') return newLabelForm.isDirty();
  return false;
}

function confirmDiscardIfDirty(): boolean {
  if (!isCurrentDirty()) return true;
  const message =
    editorMode === 'yaml' && selectedFile
      ? `Discard unsaved changes to ${selectedFile}?`
      : 'Discard this unsaved new label?';
  return window.confirm(message);
}

function setEditorView(view: EditorMode): void {
  editorMode = view;
  editorEmpty.hidden = view !== 'empty';
  yamlView.hidden = view !== 'yaml';
  newLabelView.hidden = view !== 'new';
  if (view !== 'yaml') {
    dirtyBadge.hidden = true;
  }
}

function updateActionButtons(): void {
  const disabled = !currentOutput || exporting;
  printBtn.disabled = disabled;
  pdfBtn.disabled = disabled;
}

function updateYamlControls(parse: ParseResult | null = yamlParse): void {
  if (editorMode !== 'yaml') {
    dirtyBadge.hidden = true;
    return;
  }
  const dirty = isYamlDirty();
  dirtyBadge.hidden = !dirty;
  saveState.textContent = dirty ? 'Unsaved changes' : 'Saved';
  revertBtn.disabled = !dirty || saving;
  saveYamlBtn.disabled = !dirty || !parse?.ok || saving;
}

function updateTemplateButton(): void {
  if (!provider) {
    createTemplateBtn.disabled = true;
    createTemplateBtn.textContent = 'Create template.yaml';
    return;
  }
  createTemplateBtn.disabled = false;
  const hasTemplate = yamlFiles.some((file) => file.name === 'template.yaml');
  createTemplateBtn.textContent = hasTemplate ? 'Open template.yaml' : 'Create template.yaml';
}

function updateDirectoryChrome(): void {
  if (provider) {
    directoryName.textContent = provider.name;
    modeBadge.hidden = false;
    modeBadge.textContent =
      provider.mode === 'fs-access' ? 'Local folder · read/write' : 'Fallback · downloads';
    modeBadge.className = `mode-badge ${provider.mode}`;
    storageHint.textContent =
      provider.mode === 'fs-access'
        ? 'Changes are saved directly to the selected folder.'
        : 'Fallback mode: saved files are downloaded by the browser. Move them into your folder.';
  } else {
    directoryName.textContent = 'No folder selected';
    modeBadge.hidden = true;
    modeBadge.textContent = '';
    modeBadge.className = 'mode-badge';
    storageHint.textContent = supportsDirectoryPicker()
      ? 'Choose a folder containing your YAML files and logo.'
      : 'This browser uses fallback mode: choose a folder, then move downloaded saves back into it.';
  }

  newLabelBtn.disabled = !provider;
  refreshBtn.hidden = !provider;
  openFolderBtn.textContent = provider ? 'Change folder' : 'Open folder';
  updateTemplateButton();
}

function renderFileList(): void {
  fileList.replaceChildren();
  fileCount.textContent = String(yamlFiles.length);

  if (yamlFiles.length === 0) {
    fileList.appendChild(createElement('div', 'file-list-empty', 'No YAML files yet.'));
    return;
  }

  for (const file of yamlFiles) {
    const button = createElement('button', 'file-item');
    button.type = 'button';
    button.title = file.path;
    const active = editorMode === 'yaml' && selectedFile === file.name;
    if (active) {
      button.classList.add('is-active');
      button.setAttribute('aria-current', 'true');
    }
    button.appendChild(createElement('span', 'file-icon', 'YAML'));
    button.appendChild(createElement('span', 'file-name', file.name));
    button.addEventListener('click', () => {
      void handleSelectFile(file.name);
    });
    fileList.appendChild(button);
  }
}

function renderYamlMessages(parse: ParseResult | null): void {
  yamlMessages.replaceChildren();
  if (!parse) {
    yamlMessages.hidden = true;
    yamlMessages.className = 'messages';
    return;
  }

  if (!parse.ok) {
    yamlMessages.hidden = false;
    yamlMessages.className = 'messages error';
    yamlMessages.appendChild(createElement('div', 'message-title', 'YAML error'));
    yamlMessages.appendChild(
      createElement('div', 'message-text', parse.error ?? 'Invalid YAML.'),
    );
    yamlMessages.appendChild(
      createElement('div', 'message-hint', 'Save is disabled until the YAML is valid.'),
    );
    return;
  }

  if (parse.warnings.length) {
    yamlMessages.hidden = false;
    yamlMessages.className = 'messages warning';
    yamlMessages.appendChild(createElement('div', 'message-title', 'Warnings'));
    const list = createElement('ul', 'message-list');
    for (const warning of parse.warnings) {
      list.appendChild(createElement('li', undefined, warning));
    }
    yamlMessages.appendChild(list);
    return;
  }

  yamlMessages.hidden = true;
  yamlMessages.className = 'messages';
}

function showPreviewWarnings(messages: string[]): void {
  const unique = [...new Set(messages.filter(Boolean))];
  previewWarnings.replaceChildren();
  if (unique.length === 0) {
    previewWarnings.hidden = true;
    return;
  }

  previewWarnings.hidden = false;
  previewWarnings.appendChild(createElement('div', 'preview-warnings-title', 'Notes'));
  const list = createElement('ul', 'preview-warnings-list');
  for (const message of unique) {
    list.appendChild(createElement('li', undefined, message));
  }
  previewWarnings.appendChild(list);
}

function renderWelcomeEmpty(): void {
  previewFrame.hidden = true;
  previewEmpty.replaceChildren();
  previewEmpty.hidden = false;

  const logo = createElement('img', 'welcome-logo');
  logo.src = appLogoUrl;
  logo.alt = '';
  previewEmpty.appendChild(logo);
  previewEmpty.appendChild(createElement('h2', 'empty-title', 'Set up your label folder'));
  previewEmpty.appendChild(
    createElement(
      'p',
      'empty-text',
      supportsDirectoryPicker()
        ? 'Choose a folder containing your YAML labels and logo. New and edited labels can be saved directly back to that folder.'
        : 'Choose a folder containing your YAML labels and logo. This browser uses fallback mode: saved files are downloaded so you can move them into the folder.',
    ),
  );

  const actions = createElement('div', 'empty-actions');
  const openBtn = createElement('button', 'btn primary', 'Open folder');
  openBtn.type = 'button';
  openBtn.addEventListener('click', () => {
    void handleOpenFolder();
  });
  actions.appendChild(openBtn);

  if (pendingRestoreHandle) {
    const reconnectBtn = createElement(
      'button',
      'btn secondary',
      `Reconnect ${pendingRestoreHandle.name}`,
    );
    reconnectBtn.type = 'button';
    reconnectBtn.addEventListener('click', () => {
      void handleReconnect();
    });
    actions.appendChild(reconnectBtn);
  }

  if (!supportsDirectoryPicker()) {
    const templateBtn = createElement('button', 'btn secondary', 'Download template.yaml');
    templateBtn.type = 'button';
    templateBtn.addEventListener('click', () => {
      downloadBlobFile(
        new Blob([TEMPLATE_YAML], { type: 'text/yaml;charset=utf-8' }),
        'template.yaml',
      );
      showToast('Downloaded template.yaml');
    });
    actions.appendChild(templateBtn);
  }

  previewEmpty.appendChild(actions);
  previewEmpty.appendChild(
    createElement(
      'p',
      'empty-fineprint',
      supportsDirectoryPicker()
        ? 'Everything stays in your browser. No label data is uploaded.'
        : 'Everything stays in your browser. Fallback browsers cannot pick an empty folder; use Download template.yaml to start one.',
    ),
  );
}

function renderNoYamlEmpty(): void {
  previewFrame.hidden = true;
  previewEmpty.replaceChildren();
  previewEmpty.hidden = false;

  previewEmpty.appendChild(createElement('h2', 'empty-title', 'No YAML labels in this folder'));
  previewEmpty.appendChild(
    createElement(
      'p',
      'empty-text',
      imageFiles.length
        ? 'Create a starter template.yaml to get going, or add YAML files and rescan the folder.'
        : 'Create a starter template.yaml to get going. The template references logo.png, so add a logo image to the folder and rescan when ready.',
    ),
  );

  const actions = createElement('div', 'empty-actions');
  const templateBtn = createElement('button', 'btn primary', 'Create template.yaml');
  templateBtn.type = 'button';
  templateBtn.addEventListener('click', () => {
    void handleCreateTemplate();
  });
  actions.appendChild(templateBtn);

  if (provider) {
    const newBtn = createElement('button', 'btn secondary', 'New label');
    newBtn.type = 'button';
    newBtn.addEventListener('click', () => {
      enterNewLabelMode();
    });
    actions.appendChild(newBtn);
  }

  previewEmpty.appendChild(actions);
}

function renderParseErrorEmpty(message: string): void {
  previewFrame.hidden = true;
  previewEmpty.replaceChildren();
  previewEmpty.hidden = false;
  previewEmpty.appendChild(createElement('h2', 'empty-title', 'Cannot preview this YAML'));
  previewEmpty.appendChild(
    createElement('p', 'empty-text', 'Fix the YAML in the editor to restore the label preview.'),
  );
  previewEmpty.appendChild(createElement('pre', 'empty-error', message));
}

function renderLoadingEmpty(folderName: string): void {
  previewEmpty.replaceChildren();
  previewEmpty.hidden = false;
  previewEmpty.appendChild(createElement('p', 'empty-text', `Reading “${folderName}”…`));
}

function showPreviewError(message: string): void {
  renderSequence++;
  currentOutput = null;
  previewHost.replaceChildren();
  previewFrame.hidden = true;
  outputStage.replaceChildren();
  previewWarnings.hidden = true;
  previewWarnings.replaceChildren();
  previewTitle.textContent = selectedFile ?? 'Label preview';
  updateActionButtons();
  renderParseErrorEmpty(message);
}

function scalePreview(): void {
  const sheet = previewHost.querySelector<HTMLElement>('.label-sheet');
  if (!sheet) {
    previewFrame.hidden = true;
    return;
  }

  const naturalWidth = sheet.offsetWidth;
  const naturalHeight = sheet.offsetHeight;
  if (naturalWidth === 0 || naturalHeight === 0) return;

  const stageStyle = getComputedStyle(previewStage);
  const horizontalPadding =
    parseFloat(stageStyle.paddingLeft) + parseFloat(stageStyle.paddingRight);
  const availableWidth = Math.max(160, previewStage.clientWidth - horizontalPadding);
  const scale = Math.min(1, availableWidth / naturalWidth);

  previewFrame.style.width = `${naturalWidth * scale}px`;
  previewFrame.style.height = `${naturalHeight * scale}px`;
  previewScaler.style.width = `${naturalWidth}px`;
  previewScaler.style.height = `${naturalHeight}px`;
  previewScaler.style.transform = `scale(${scale})`;
}

async function renderPreview(
  data: LabelData,
  options: { labelFilename: string | null; warnings: string[]; previewTitle: string },
): Promise<void> {
  const sequence = ++renderSequence;
  let logo: LogoResolution;
  try {
    logo = await logoStore.resolve(data.logo);
  } catch (error) {
    if (sequence === renderSequence) {
      showPreviewError(`Logo error: ${errorMessage(error)}`);
    }
    return;
  }
  if (sequence !== renderSequence) return;

  const renderInput: LabelRenderInput = {
    data,
    logoUrl: logo.url,
    logoPath: logo.resolvedPath ?? logo.requestedPath,
  };
  const sheet = createLabelElement(renderInput);

  previewEmpty.hidden = true;
  previewFrame.hidden = false;
  previewHost.replaceChildren(sheet);
  const fit = fitLabelText(sheet);

  const outputClone = sheet.cloneNode(true) as HTMLElement;
  outputStage.replaceChildren(outputClone);

  currentOutput = { data, labelFilename: options.labelFilename };
  previewTitle.textContent = options.previewTitle;

  const warnings = [...options.warnings];
  if (logo.warning) warnings.push(logo.warning);
  if (fit.overflow) {
    warnings.push('Some text is too long to fit its panel even at the minimum font size.');
  }
  showPreviewWarnings(warnings);
  updateActionButtons();
  requestAnimationFrame(scalePreview);
}

function showNoFilesState(): void {
  fileOpenSequence++;
  renderSequence++;
  selectedFile = null;
  savedContent = '';
  yamlParse = null;
  currentOutput = null;

  previewHost.replaceChildren();
  previewFrame.hidden = true;
  outputStage.replaceChildren();
  previewWarnings.hidden = true;
  previewWarnings.replaceChildren();
  previewTitle.textContent = 'No label selected';
  updateActionButtons();
  renderNoYamlEmpty();

  yamlEditor.value = '';
  yamlFileLabel.textContent = '';
  saveState.textContent = '';
  dirtyBadge.hidden = true;
  renderYamlMessages(null);
  setEditorView('empty');
  editorTitle.textContent = 'No label selected';
  editorEmpty.textContent = 'Choose a label from the sidebar or create a new one.';

  renderFileList();
  updateTemplateButton();
}

function resetForNewDirectory(): void {
  fileOpenSequence++;
  renderSequence++;
  selectedFile = null;
  savedContent = '';
  yamlParse = null;
  currentOutput = null;
  yamlFiles = [];
  imageFiles = [];

  yamlEditor.value = '';
  yamlFileLabel.textContent = '';
  saveState.textContent = '';
  dirtyBadge.hidden = true;
  renderYamlMessages(null);
  setEditorView('empty');
  editorTitle.textContent = 'No label selected';
  editorEmpty.textContent = 'Choose a label from the sidebar or create a new one.';

  previewHost.replaceChildren();
  previewFrame.hidden = true;
  outputStage.replaceChildren();
  previewWarnings.hidden = true;
  previewWarnings.replaceChildren();
  previewTitle.textContent = 'No label selected';
  updateActionButtons();
  renderLoadingEmpty(provider?.name ?? 'folder');

  fileList.replaceChildren();
  fileCount.textContent = '0';
  updateTemplateButton();
}

async function openLabelFile(filename: string): Promise<void> {
  if (!provider) return;
  const sequence = ++fileOpenSequence;
  const content = await provider.readText(filename);
  if (sequence !== fileOpenSequence) return;

  selectedFile = filename;
  savedContent = content;
  yamlEditor.value = content;
  yamlEditor.scrollTop = 0;
  yamlFileLabel.textContent = filename;
  setEditorView('yaml');
  editorTitle.textContent = filename;
  renderFileList();
  updateEditorForYamlContent();
}

async function handleSelectFile(filename: string): Promise<void> {
  if (editorMode === 'yaml' && selectedFile === filename) return;
  if (!confirmDiscardIfDirty()) return;
  try {
    await openLabelFile(filename);
  } catch (error) {
    showToast(`Unable to open ${filename}: ${errorMessage(error)}`, 'error');
  }
}

function updateEditorForYamlContent(): void {
  const parse = parseLabelYaml(yamlEditor.value);
  yamlParse = parse;
  renderYamlMessages(parse);
  updateYamlControls(parse);

  if (!parse.ok) {
    showPreviewError(parse.error ?? 'Invalid YAML.');
    return;
  }

  void renderPreview(parse.data, {
    labelFilename: selectedFile,
    warnings: parse.warnings,
    previewTitle: selectedFile ?? 'Label preview',
  }).catch((error) => {
    showToast(`Preview failed: ${errorMessage(error)}`, 'error');
  });
}

async function refreshFiles(options: {
  preferredFile?: string | null;
  reloadSelected?: boolean;
  initial?: boolean;
} = {}): Promise<void> {
  if (!provider) return;

  const entries = await provider.listFiles();
  yamlFiles = entries
    .filter((entry) => entry.kind === 'yaml' && !entry.path.includes('/'))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  imageFiles = entries
    .filter((entry) => entry.kind === 'image' && !entry.path.includes('/'))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

  newLabelForm.setLogoOptions(imageFiles.map((file) => file.name));
  updateTemplateButton();

  const preferred =
    options.preferredFile ??
    (selectedFile && editorMode === 'yaml' && yamlFiles.some((file) => file.name === selectedFile)
      ? selectedFile
      : null);
  const target =
    preferred && yamlFiles.some((file) => file.name === preferred)
      ? preferred
      : (yamlFiles[0]?.name ?? null);

  if (!target) {
    showNoFilesState();
    return;
  }

  const shouldOpen =
    Boolean(options.initial) ||
    Boolean(options.reloadSelected) ||
    editorMode !== 'yaml' ||
    target !== selectedFile;

  if (shouldOpen) {
    try {
      await openLabelFile(target);
    } catch (error) {
      showToast(`Unable to open ${target}: ${errorMessage(error)}`, 'error');
      showNoFilesState();
    }
  } else {
    renderFileList();
  }
}

async function applyProvider(newProvider: DirectoryProvider): Promise<void> {
  provider = newProvider;
  logoStore.setProvider(newProvider);
  pendingRestoreHandle = null;
  resetForNewDirectory();
  updateDirectoryChrome();

  try {
    await refreshFiles({ initial: true, reloadSelected: true });
  } catch (error) {
    showToast(`Could not read folder: ${errorMessage(error)}`, 'error');
    showNoFilesState();
  }
}

function defaultLogoPath(): string {
  const logo = imageFiles.find((file) => file.name.toLowerCase() === 'logo.png');
  return logo?.name ?? imageFiles[0]?.name ?? 'logo.png';
}

function safeNormalizedFilename(input: string): string | null {
  try {
    return normalizeLabelFilename(input);
  } catch {
    return null;
  }
}

function handleNewLabelDraftChange(draft: NewLabelDraft): void {
  if (editorMode !== 'new') return;
  newLabelForm.setError(null);
  previewTitle.textContent = 'New label';
  void renderPreview(draft.data, {
    labelFilename: safeNormalizedFilename(draft.filenameInput),
    warnings: [],
    previewTitle: 'New label',
  }).catch((error) => {
    showToast(`Preview failed: ${errorMessage(error)}`, 'error');
  });
}

function enterNewLabelMode(): void {
  if (!provider) {
    showToast('Open a folder first.', 'error');
    return;
  }
  if (editorMode === 'new') {
    if (newLabelForm.isDirty() && !window.confirm('Start over and discard this draft?')) return;
  } else if (!confirmDiscardIfDirty()) {
    return;
  }

  fileOpenSequence++;
  previewWarnings.hidden = true;
  previewWarnings.replaceChildren();
  setEditorView('new');
  editorTitle.textContent = 'New label';
  dirtyBadge.hidden = true;
  previewTitle.textContent = 'New label';
  newLabelForm.setLogoOptions(imageFiles.map((file) => file.name));
  newLabelForm.reset(defaultLogoPath());
  renderFileList();
  newLabelForm.focusFilename();
}

async function handleCancelNewLabel(): Promise<void> {
  if (editorMode !== 'new') return;
  if (newLabelForm.isDirty() && !window.confirm('Discard this new label?')) return;

  const fallbackFile =
    selectedFile && yamlFiles.some((file) => file.name === selectedFile)
      ? selectedFile
      : (yamlFiles[0]?.name ?? null);

  if (fallbackFile) {
    try {
      await openLabelFile(fallbackFile);
    } catch (error) {
      showToast(`Unable to open ${fallbackFile}: ${errorMessage(error)}`, 'error');
      showNoFilesState();
    }
  } else {
    showNoFilesState();
  }
}

async function handleSaveNewLabel(): Promise<void> {
  if (!provider || editorMode !== 'new' || saving) return;
  const draft = newLabelForm.getDraft();

  let filename: string;
  try {
    filename = normalizeLabelFilename(draft.filenameInput);
  } catch (error) {
    newLabelForm.setError(errorMessage(error));
    newLabelForm.focusFilename();
    return;
  }

  const existing = yamlFiles.find(
    (file) => file.name.toLowerCase() === filename.toLowerCase(),
  );
  const target = existing ? existing.name : filename;
  if (existing && !window.confirm(`${existing.name} already exists. Overwrite it?`)) {
    return;
  }

  saving = true;
  newLabelForm.setError(null);
  newLabelForm.setBusy(true);
  try {
    await provider.writeText(target, stringifyLabelYaml(draft.data));
    await refreshFiles({ preferredFile: target, reloadSelected: true });
    showToast(provider.mode === 'fallback' ? `Downloaded ${target}` : `Saved ${target}`);
  } catch (error) {
    newLabelForm.setError(`Could not save: ${errorMessage(error)}`);
    showToast(`Could not save ${target}: ${errorMessage(error)}`, 'error');
  } finally {
    saving = false;
    newLabelForm.setBusy(false);
  }
}

async function handleSaveYaml(): Promise<void> {
  if (!provider || !selectedFile || editorMode !== 'yaml' || saving) return;
  const parse = parseLabelYaml(yamlEditor.value);
  if (!parse.ok) {
    updateEditorForYamlContent();
    showToast('Fix the YAML error before saving.', 'error');
    return;
  }

  const filename = selectedFile;
  const content = yamlEditor.value;
  saving = true;
  updateYamlControls(parse);
  try {
    await provider.writeText(filename, content);
    savedContent = content;
    saving = false;
    updateEditorForYamlContent();
    renderFileList();
    showToast(provider.mode === 'fallback' ? `Downloaded ${filename}` : `Saved ${filename}`);
  } catch (error) {
    saving = false;
    updateYamlControls(parse);
    showToast(`Could not save ${filename}: ${errorMessage(error)}`, 'error');
  }
}

function handleRevertYaml(): void {
  if (editorMode !== 'yaml' || yamlEditor.value === savedContent) return;
  yamlEditor.value = savedContent;
  updateEditorForYamlContent();
  showToast('Reverted to the saved version.');
}

async function handleCreateTemplate(): Promise<void> {
  if (!provider) return;
  const existing = yamlFiles.find((file) => file.name.toLowerCase() === 'template.yaml');

  if (existing) {
    if (!confirmDiscardIfDirty()) return;
    try {
      await openLabelFile(existing.name);
    } catch (error) {
      showToast(`Unable to open ${existing.name}: ${errorMessage(error)}`, 'error');
    }
    return;
  }

  if (!confirmDiscardIfDirty()) return;
  try {
    await provider.writeText('template.yaml', TEMPLATE_YAML);
    await refreshFiles({ preferredFile: 'template.yaml', reloadSelected: true });
    showToast(
      provider.mode === 'fallback' ? 'Downloaded template.yaml' : 'Created template.yaml',
    );
  } catch (error) {
    showToast(`Could not create template.yaml: ${errorMessage(error)}`, 'error');
  }
}

async function handleRescan(): Promise<void> {
  if (!provider) return;
  if (!confirmDiscardIfDirty()) return;
  try {
    logoStore.clearCache();
    await refreshFiles({ preferredFile: selectedFile, reloadSelected: true });
    showToast('Folder rescanned.');
  } catch (error) {
    showToast(`Could not rescan folder: ${errorMessage(error)}`, 'error');
  }
}

async function handleOpenFolder(): Promise<void> {
  if (!confirmDiscardIfDirty()) return;

  const picker = window.showDirectoryPicker;
  if (picker) {
    try {
      const handle = await picker.call(window, {
        id: 'shipping-label-directory',
        mode: 'readwrite',
      });
      const allowed = await requestReadWritePermission(handle, true);
      if (!allowed) {
        showToast('Read/write permission is required to save labels.', 'error');
        return;
      }
      await saveDirectoryHandle(handle);
      await applyProvider(new FsAccessProvider(handle));
    } catch (error) {
      if (isAbortError(error)) return;
      showToast(`Could not open folder: ${errorMessage(error)}`, 'error');
    }
    return;
  }

  fallbackInput.value = '';
  fallbackInput.click();
}

function handleFallbackFiles(): void {
  const selected = fallbackInput.files ? Array.from(fallbackInput.files) : [];
  fallbackInput.value = '';
  if (selected.length === 0) {
    showToast(
      'No files selected. In fallback mode, choose a folder that contains at least one file.',
      'error',
    );
    return;
  }

  const fallbackProvider = createFallbackProvider(selected);
  void applyProvider(fallbackProvider);
}

async function handleReconnect(): Promise<void> {
  const handle = pendingRestoreHandle;
  if (!handle) return;
  if (!confirmDiscardIfDirty()) return;
  const allowed = await requestReadWritePermission(handle, true);
  if (!allowed) {
    showToast('Folder permission was denied. Choose the folder again.', 'error');
    return;
  }
  await saveDirectoryHandle(handle);
  await applyProvider(new FsAccessProvider(handle));
}

async function restoreLastFolder(): Promise<void> {
  if (!supportsDirectoryPicker()) return;
  const handle = await loadDirectoryHandle();
  if (!handle) return;

  const allowed = await requestReadWritePermission(handle, false);
  if (allowed) {
    await applyProvider(new FsAccessProvider(handle));
    return;
  }

  pendingRestoreHandle = handle;
  renderWelcomeEmpty();
}

async function handlePrint(): Promise<void> {
  if (!currentOutput || exporting) return;
  const sheet = outputStage.querySelector<HTMLElement>('.label-sheet');
  if (!sheet) return;
  try {
    await waitForImages(sheet);
    window.print();
  } catch (error) {
    showToast(`Could not prepare print view: ${errorMessage(error)}`, 'error');
  }
}

async function handleExportPdf(): Promise<void> {
  if (!currentOutput || exporting) return;
  const sheet = outputStage.querySelector<HTMLElement>('.label-sheet');
  if (!sheet) return;

  exporting = true;
  pdfBtn.textContent = 'Exporting…';
  updateActionButtons();
  try {
    const filename = pdfFilenameFor(currentOutput.labelFilename, currentOutput.data.title);
    const { exportPdfFromElement } = await import('./pdf');
    await exportPdfFromElement(sheet, filename);
    showToast(`Exported ${filename}`);
  } catch (error) {
    showToast(`PDF export failed: ${errorMessage(error)}`, 'error');
  } finally {
    exporting = false;
    pdfBtn.textContent = 'Export PDF';
    updateActionButtons();
  }
}

openFolderBtn.addEventListener('click', () => {
  void handleOpenFolder();
});
refreshBtn.addEventListener('click', () => {
  void handleRescan();
});
newLabelBtn.addEventListener('click', () => {
  enterNewLabelMode();
});
createTemplateBtn.addEventListener('click', () => {
  void handleCreateTemplate();
});
printBtn.addEventListener('click', () => {
  void handlePrint();
});
pdfBtn.addEventListener('click', () => {
  void handleExportPdf();
});
saveYamlBtn.addEventListener('click', () => {
  void handleSaveYaml();
});
revertBtn.addEventListener('click', handleRevertYaml);
yamlEditor.addEventListener('input', () => {
  if (editorMode === 'yaml') {
    updateEditorForYamlContent();
  }
});
fallbackInput.addEventListener('change', handleFallbackFiles);

window.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return;
  if (editorMode === 'yaml') {
    event.preventDefault();
    void handleSaveYaml();
  } else if (editorMode === 'new') {
    event.preventDefault();
    void handleSaveNewLabel();
  }
});

window.addEventListener('beforeunload', (event) => {
  if (!isCurrentDirty()) return;
  event.preventDefault();
  event.returnValue = '';
});

const resizeObserver =
  typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver(() => {
        scalePreview();
      })
    : null;
if (resizeObserver) {
  resizeObserver.observe(previewStage);
}
window.addEventListener('resize', scalePreview);

function initialize(): void {
  brandLogo.src = appLogoUrl;
  const favicon = document.createElement('link');
  favicon.rel = 'icon';
  favicon.type = 'image/png';
  favicon.href = appLogoUrl;
  document.head.appendChild(favicon);

  updateDirectoryChrome();
  renderFileList();
  renderWelcomeEmpty();
  setEditorView('empty');
  updateActionButtons();
  renderYamlMessages(null);
  updateYamlControls(null);
  void restoreLastFolder();
}

initialize();
