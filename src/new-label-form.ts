import { normalizeLabelFilename } from './files';
import type { LabelData, Party } from './types';
import { PARTY_FIELDS } from './yaml';

export interface NewLabelDraft {
  filenameInput: string;
  data: LabelData;
}

interface NewLabelFormCallbacks {
  onChange: (draft: NewLabelDraft) => void;
  onCancel: () => void;
  onSave: () => void;
}

interface PartyFieldDefinition {
  key: keyof Party;
  label: string;
  full?: boolean;
  textarea?: boolean;
  placeholder?: string;
}

const PARTY_FORM_FIELDS: PartyFieldDefinition[] = [
  { key: 'name', label: 'Name', full: true, placeholder: 'Contact name' },
  { key: 'company', label: 'Company', full: true, placeholder: 'Company name' },
  {
    key: 'address',
    label: 'Address',
    full: true,
    textarea: true,
    placeholder: 'Street / building, one line per row',
  },
  { key: 'city', label: 'City' },
  { key: 'state', label: 'State' },
  { key: 'postalCode', label: 'Postal code' },
  { key: 'country', label: 'Country' },
  { key: 'phone', label: 'Phone', full: true },
  { key: 'email', label: 'Email', full: true },
  { key: 'taxId', label: 'Tax ID', full: true, placeholder: 'GSTIN / VAT / Tax ID' },
];

function createField(
  id: string,
  name: string,
  labelText: string,
  options: { full?: boolean; textarea?: boolean; placeholder?: string } = {},
): HTMLElement {
  const field = document.createElement('div');
  field.className = `field${options.full ? ' field-full' : ''}`;

  const label = document.createElement('label');
  label.htmlFor = id;
  label.textContent = labelText;

  const control = options.textarea
    ? document.createElement('textarea')
    : document.createElement('input');
  control.id = id;
  control.name = name;
  if (options.placeholder) control.placeholder = options.placeholder;
  if (control instanceof HTMLTextAreaElement) {
    control.rows = 3;
  } else {
    control.type = 'text';
    control.autocomplete = 'off';
  }

  field.appendChild(label);
  field.appendChild(control);
  return field;
}

function createPartyFieldset(prefix: 'consignee' | 'shipper', legendText: string): HTMLElement {
  const fieldset = document.createElement('fieldset');
  fieldset.className = 'form-section';

  const legend = document.createElement('legend');
  legend.textContent = legendText;
  fieldset.appendChild(legend);

  const grid = document.createElement('div');
  grid.className = 'form-grid';
  for (const def of PARTY_FORM_FIELDS) {
    grid.appendChild(
      createField(
        `new-${prefix}-${def.key}`,
        `${prefix}.${def.key}`,
        def.label,
        {
          full: def.full,
          textarea: def.textarea,
          placeholder: def.placeholder,
        },
      ),
    );
  }
  fieldset.appendChild(grid);
  return fieldset;
}

export class NewLabelForm {
  readonly element: HTMLFormElement;

  private readonly filenameInput: HTMLInputElement;
  private readonly filenameHint: HTMLElement;
  private readonly titleInput: HTMLInputElement;
  private readonly logoInput: HTMLInputElement;
  private readonly logoOptions: HTMLDataListElement;
  private readonly errorBox: HTMLElement;
  private readonly cancelButton: HTMLButtonElement;
  private readonly saveButton: HTMLButtonElement;
  private readonly callbacks: NewLabelFormCallbacks;
  private baselineLogo = 'logo.png';

  constructor(callbacks: NewLabelFormCallbacks) {
    this.callbacks = callbacks;
    this.element = document.createElement('form');
    this.element.className = 'new-label-form';
    this.element.noValidate = true;

    const filenameField = createField(
      'new-filename',
      'filename',
      'File name',
      { full: true, placeholder: 'e.g. order-1042' },
    );
    this.element.appendChild(filenameField);
    this.filenameInput = this.element.querySelector<HTMLInputElement>('#new-filename')!;
    this.filenameHint = document.createElement('div');
    this.filenameHint.className = 'field-hint';
    filenameField.appendChild(this.filenameHint);

    const identityGrid = document.createElement('div');
    identityGrid.className = 'form-grid';
    identityGrid.appendChild(
      createField('new-title', 'title', 'Title', {
        full: true,
        placeholder: 'Shipping Label',
      }),
    );
    const logoField = createField('new-logo', 'logo', 'Logo path', {
      full: true,
      placeholder: 'logo.png',
    });
    this.logoInput = logoField.querySelector<HTMLInputElement>('#new-logo')!;
    this.logoOptions = document.createElement('datalist');
    this.logoOptions.id = 'new-logo-options';
    this.logoInput.setAttribute('list', this.logoOptions.id);
    logoField.appendChild(this.logoOptions);
    identityGrid.appendChild(logoField);
    this.element.appendChild(identityGrid);
    this.titleInput = this.element.querySelector<HTMLInputElement>('#new-title')!;

    this.element.appendChild(createPartyFieldset('consignee', 'Consignee'));
    this.element.appendChild(createPartyFieldset('shipper', 'Shipper'));

    this.errorBox = document.createElement('div');
    this.errorBox.className = 'form-error';
    this.errorBox.setAttribute('role', 'alert');
    this.errorBox.hidden = true;
    this.element.appendChild(this.errorBox);

    const actions = document.createElement('div');
    actions.className = 'editor-actions';
    this.cancelButton = document.createElement('button');
    this.cancelButton.type = 'button';
    this.cancelButton.className = 'btn ghost';
    this.cancelButton.textContent = 'Cancel';
    this.saveButton = document.createElement('button');
    this.saveButton.type = 'submit';
    this.saveButton.className = 'btn primary';
    this.saveButton.textContent = 'Save label';
    actions.appendChild(this.cancelButton);
    actions.appendChild(this.saveButton);
    this.element.appendChild(actions);

    this.filenameInput.addEventListener('input', () => this.updateFilenameHint());
    this.element.addEventListener('input', () => this.emitChange());
    this.element.addEventListener('submit', (event) => {
      event.preventDefault();
      this.callbacks.onSave();
    });
    this.cancelButton.addEventListener('click', () => this.callbacks.onCancel());

    this.updateFilenameHint();
  }

  private getControl(name: string): HTMLInputElement | HTMLTextAreaElement {
    const control = this.element.elements.namedItem(name);
    if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) {
      return control;
    }
    throw new Error(`Missing form control: ${name}`);
  }

  private readParty(prefix: 'consignee' | 'shipper'): Party {
    const party = {} as Party;
    for (const field of PARTY_FIELDS) {
      party[field] = this.getControl(`${prefix}.${field}`).value.trim();
    }
    return party;
  }

  getDraft(): NewLabelDraft {
    const title = this.titleInput.value.trim() || 'Shipping Label';
    const logo = this.logoInput.value.trim() || 'logo.png';
    return {
      filenameInput: this.filenameInput.value,
      data: {
        title,
        logo,
        consignee: this.readParty('consignee'),
        shipper: this.readParty('shipper'),
      },
    };
  }

  isDirty(): boolean {
    if (this.filenameInput.value.trim()) return true;
    if (this.titleInput.value.trim() && this.titleInput.value.trim() !== 'Shipping Label') return true;
    if (this.logoInput.value.trim() && this.logoInput.value.trim() !== this.baselineLogo) return true;

    for (const prefix of ['consignee', 'shipper'] as const) {
      for (const field of PARTY_FIELDS) {
        if (this.getControl(`${prefix}.${field}`).value.trim()) return true;
      }
    }
    return false;
  }

  setLogoOptions(paths: string[]): void {
    this.logoOptions.replaceChildren();
    for (const path of paths) {
      const option = document.createElement('option');
      option.value = path;
      this.logoOptions.appendChild(option);
    }
  }

  reset(defaultLogo: string): void {
    this.element.reset();
    this.baselineLogo = defaultLogo;
    this.titleInput.value = 'Shipping Label';
    this.logoInput.value = defaultLogo;
    this.errorBox.hidden = true;
    this.errorBox.textContent = '';
    this.setBusy(false);
    this.updateFilenameHint();
    this.emitChange();
  }

  setError(message: string | null): void {
    if (!message) {
      this.errorBox.hidden = true;
      this.errorBox.textContent = '';
      return;
    }
    this.errorBox.hidden = false;
    this.errorBox.textContent = message;
  }

  setBusy(busy: boolean): void {
    this.saveButton.disabled = busy;
    this.cancelButton.disabled = busy;
    this.saveButton.textContent = busy ? 'Saving…' : 'Save label';
  }

  focusFilename(): void {
    this.filenameInput.focus();
    this.filenameInput.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  private emitChange(): void {
    this.callbacks.onChange(this.getDraft());
  }

  private updateFilenameHint(): void {
    try {
      const filename = normalizeLabelFilename(this.filenameInput.value);
      this.filenameHint.textContent = `Will be saved as ${filename}`;
    } catch (error) {
      this.filenameHint.textContent =
        this.filenameInput.value.trim() === ''
          ? 'Choose a name for the YAML file.'
          : (error as Error).message;
    }
  }
}
