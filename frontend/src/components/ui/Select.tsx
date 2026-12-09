import React, {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Plus, Search } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface SelectProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
  label?: string;
  description?: string;
  error?: string;
  size?: 'sm' | 'md';
  searchable?: boolean;
  searchPlaceholder?: string;
  options?: SelectOption[];
  placeholder?: string;
  containerClassName?: string;
  onAddNew?: (searchQuery: string) => void;
  addNewLabel?: string;
}

function extractOptionsFromChildren(children: React.ReactNode): SelectOption[] {
  const list: SelectOption[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    if (child.type === React.Fragment) {
      list.push(...extractOptionsFromChildren((child.props as { children?: React.ReactNode }).children));
      return;
    }
    if (child.type === 'option') {
      const props = child.props as React.OptionHTMLAttributes<HTMLOptionElement> & {
        children?: React.ReactNode;
      };
      const value = props.value !== undefined ? String(props.value) : extractText(props.children);
      const label = extractText(props.children) || value;
      list.push({
        value,
        label,
        disabled: Boolean(props.disabled),
      });
    } else if (child.type === 'optgroup') {
      const props = child.props as { children?: React.ReactNode };
      list.push(...extractOptionsFromChildren(props.children));
    }
  });
  return list;
}

function extractText(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (React.isValidElement(node)) {
    return extractText((node.props as { children?: React.ReactNode }).children);
  }
  return '';
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  (
    {
      label,
      description,
      error,
      required,
      id,
      name,
      value,
      defaultValue,
      disabled,
      size = 'md',
      searchable,
      searchPlaceholder = 'Filter options...',
      options: optionsProp,
      placeholder,
      className = '',
      containerClassName = '',
      onAddNew,
      addNewLabel = 'Add New',
      children,
      onChange,
      onBlur,
      ...rest
    },
    ref,
  ) => {
    const generatedId = useId();
    const selectId = id || name || generatedId;
    const listboxId = `${selectId}-listbox`;

    const parsedOptions = useMemo(() => {
      if (optionsProp && optionsProp.length > 0) return optionsProp;
      return extractOptionsFromChildren(children);
    }, [optionsProp, children]);

    const nativeRef = useRef<HTMLSelectElement | null>(null);
    const wrapperRef = useRef<HTMLDivElement | null>(null);
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const menuRef = useRef<HTMLDivElement | null>(null);
    const searchInputRef = useRef<HTMLInputElement | null>(null);

    const mergeRef = useCallback(
      (el: HTMLSelectElement | null) => {
        nativeRef.current = el;
        if (typeof ref === 'function') {
          ref(el);
        } else if (ref) {
          (ref as React.MutableRefObject<HTMLSelectElement | null>).current = el;
        }
      },
      [ref],
    );

    const isControlled = value !== undefined;
    const [uncontrolledVal, setUncontrolledVal] = useState<string>(() => {
      if (defaultValue !== undefined) return String(defaultValue);
      return parsedOptions[0]?.value ?? '';
    });

    // Keep uncontrolled / RHF value in sync with native hidden <select>
    useEffect(() => {
      if (!isControlled && nativeRef.current) {
        const nativeVal = nativeRef.current.value;
        if (nativeVal !== uncontrolledVal) {
          setUncontrolledVal(nativeVal);
        }
      }
    });

    const currentValue = isControlled ? String(value ?? '') : uncontrolledVal;

    const [open, setOpen] = useState(false);
    const [menuPos, setMenuPos] = useState<{
      top?: number;
      bottom?: number;
      left: number;
      width: number;
    }>({ top: 0, left: 0, width: 200 });
    const [searchQuery, setSearchQuery] = useState('');
    const [activeIndex, setActiveIndex] = useState<number>(-1);
    const typeaheadRef = useRef<{ buffer: string; timer: number | null }>({
      buffer: '',
      timer: null,
    });

    const selectedOption = useMemo(
      () => parsedOptions.find((o) => o.value === currentValue),
      [parsedOptions, currentValue],
    );

    const showSearch =
      searchable !== undefined
        ? searchable
        : Boolean(onAddNew) || parsedOptions.length >= 8;

    const addNewEntityName = useMemo(() => {
      const stripped = addNewLabel.replace(/^add\s+new\s+/i, '').replace(/^add\s+/i, '').trim();
      return stripped || 'item';
    }, [addNewLabel]);

    const filteredOptions = useMemo(() => {
      if (!showSearch || !searchQuery.trim()) return parsedOptions;
      const q = searchQuery.trim().toLowerCase();
      return parsedOptions.filter((o) => o.label.toLowerCase().includes(q));
    }, [parsedOptions, showSearch, searchQuery]);

    const hasExactQueryMatch = useMemo(() => {
      const q = searchQuery.trim().toLowerCase();
      if (!q) return false;
      return parsedOptions.some((o) => o.value !== '' && o.label.toLowerCase() === q);
    }, [parsedOptions, searchQuery]);

    const closeDropdown = useCallback(() => {
      setOpen(false);
      setSearchQuery('');
    }, []);

    const updatePosition = useCallback(() => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      const openUpward = spaceBelow < 240 && spaceAbove > spaceBelow;
      const width = Math.max(rect.width, 160);
      const maxLeft = Math.max(8, window.innerWidth - width - 8);
      const left = Math.min(Math.max(8, rect.left), maxLeft);
      if (openUpward) {
        setMenuPos({ bottom: window.innerHeight - rect.top + 4, left, width });
      } else {
        setMenuPos({ top: rect.bottom + 4, left, width });
      }
    }, []);

    const openDropdown = useCallback(() => {
      if (disabled) return;
      updatePosition();
      const selectedIdx = parsedOptions.findIndex(
        (o) => o.value === currentValue && !o.disabled,
      );
      setActiveIndex(selectedIdx >= 0 ? selectedIdx : parsedOptions.findIndex((o) => !o.disabled));
      setOpen(true);
    }, [disabled, parsedOptions, currentValue, updatePosition]);

    useEffect(() => {
      if (!open) return;
      const handleOutside = (e: MouseEvent) => {
        const target = e.target as Node;
        const inWrapper = wrapperRef.current?.contains(target);
        const inMenu = menuRef.current?.contains(target);
        if (!inWrapper && !inMenu) {
          closeDropdown();
        }
      };
      const handleRepos = () => updatePosition();
      document.addEventListener('mousedown', handleOutside);
      window.addEventListener('resize', handleRepos);
      window.addEventListener('scroll', handleRepos, true);
      return () => {
        document.removeEventListener('mousedown', handleOutside);
        window.removeEventListener('resize', handleRepos);
        window.removeEventListener('scroll', handleRepos, true);
      };
    }, [open, closeDropdown, updatePosition]);

    useEffect(() => {
      if (open && showSearch) {
        const idTimer = window.setTimeout(() => searchInputRef.current?.focus(), 10);
        return () => window.clearTimeout(idTimer);
      }
      return undefined;
    }, [open, showSearch]);

    const commitSelection = useCallback(
      (nextVal: string) => {
        if (!isControlled) {
          setUncontrolledVal(nextVal);
        }

        const nativeEl = nativeRef.current;
        if (nativeEl) {
          const nativeSetter = Object.getOwnPropertyDescriptor(
            window.HTMLSelectElement.prototype,
            'value',
          )?.set;
          if (nativeSetter) {
            nativeSetter.call(nativeEl, nextVal);
          } else {
            nativeEl.value = nextVal;
          }
          nativeEl.dispatchEvent(new Event('change', { bubbles: true }));
          if (onChange) {
            onChange({
              target: nativeEl,
              currentTarget: nativeEl,
              bubbles: true,
              type: 'change',
            } as React.ChangeEvent<HTMLSelectElement>);
          }
        } else if (onChange) {
          const pseudoTarget = { value: nextVal, name: name ?? '' } as HTMLSelectElement;
          onChange({
            target: pseudoTarget,
            currentTarget: pseudoTarget,
            type: 'change',
          } as React.ChangeEvent<HTMLSelectElement>);
        }

        closeDropdown();
        triggerRef.current?.focus();
      },
      [isControlled, onChange, name, closeDropdown],
    );

    const moveActive = useCallback(
      (delta: number) => {
        if (filteredOptions.length === 0) return;
        let idx = activeIndex;
        for (let step = 0; step < filteredOptions.length; step += 1) {
          idx = (idx + delta + filteredOptions.length) % filteredOptions.length;
          if (!filteredOptions[idx].disabled) {
            setActiveIndex(idx);
            break;
          }
        }
      },
      [filteredOptions, activeIndex],
    );

    const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (disabled) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!open) {
          openDropdown();
        } else {
          moveActive(e.key === 'ArrowDown' ? 1 : -1);
        }
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (!open) {
          openDropdown();
        } else if (activeIndex >= 0 && filteredOptions[activeIndex] && !filteredOptions[activeIndex].disabled) {
          commitSelection(filteredOptions[activeIndex].value);
        }
        return;
      }
      if (e.key === 'Escape' && open) {
        e.preventDefault();
        closeDropdown();
        return;
      }
      if (e.key === 'Home' && open) {
        e.preventDefault();
        const firstEnabled = filteredOptions.findIndex((o) => !o.disabled);
        if (firstEnabled >= 0) setActiveIndex(firstEnabled);
        return;
      }
      if (e.key === 'End' && open) {
        e.preventDefault();
        for (let i = filteredOptions.length - 1; i >= 0; i -= 1) {
          if (!filteredOptions[i].disabled) {
            setActiveIndex(i);
            break;
          }
        }
        return;
      }
      // Typeahead selection when closed or when search box isn't focused
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const ta = typeaheadRef.current;
        if (ta.timer) window.clearTimeout(ta.timer);
        ta.buffer += e.key.toLowerCase();
        ta.timer = window.setTimeout(() => {
          ta.buffer = '';
        }, 550);
        const matchIdx = filteredOptions.findIndex(
          (o) => !o.disabled && o.label.toLowerCase().startsWith(ta.buffer),
        );
        if (matchIdx >= 0) {
          if (open) {
            setActiveIndex(matchIdx);
          } else {
            commitSelection(filteredOptions[matchIdx].value);
          }
        }
      }
    };

    const heightClass = size === 'sm' ? 'h-9 px-3 text-xs sm:text-sm' : 'h-10 px-3.5 text-sm';

    return (
      <div ref={wrapperRef} className={`w-full relative ${containerClassName}`}>
        {label && (
          <label htmlFor={selectId} className="block text-[13px] font-medium text-ink mb-1.5">
            {label}
            {required && <span className="text-status-errorText ml-0.5">*</span>}
          </label>
        )}

        {/* Hidden synchronized native select preserves React Hook Form ref/FormData & test fireEvent compatibility */}
        <select
          ref={mergeRef}
          tabIndex={-1}
          aria-hidden="true"
          name={name}
          value={isControlled ? currentValue : undefined}
          defaultValue={!isControlled ? defaultValue : undefined}
          disabled={disabled}
          onChange={(e) => {
            if (!isControlled) setUncontrolledVal(e.target.value);
            onChange?.(e);
          }}
          onBlur={onBlur}
          className="sr-only"
          {...rest}
        >
          {optionsProp
            ? optionsProp.map((o) => (
                <option key={o.value} value={o.value} disabled={o.disabled}>
                  {o.label}
                </option>
              ))
            : children}
        </select>

        <button
          ref={triggerRef}
          id={selectId}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls={listboxId}
          aria-label={rest['aria-label']}
          disabled={disabled}
          onClick={() => (open ? closeDropdown() : openDropdown())}
          onKeyDown={handleTriggerKeyDown}
          className={`w-full ${heightClass} rounded-md border bg-surface text-left text-ink flex items-center justify-between gap-2 transition-colors focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand disabled:bg-surface-subtle disabled:text-ink-muted disabled:cursor-not-allowed ${
            error ? 'border-status-errorText' : 'border-line-strong hover:border-brand/60'
          } ${className}`}
        >
          <span className={`truncate ${!selectedOption ? 'text-ink-muted' : 'text-ink'}`}>
            {selectedOption?.label || placeholder || 'Select option'}
          </span>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-ink-secondary transition-transform duration-150 ${
              open ? 'rotate-180' : ''
            }`}
            strokeWidth={1.75}
          />
        </button>

        {open &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              ref={menuRef}
              style={{
                position: 'fixed',
                top: menuPos.top !== undefined ? `${menuPos.top}px` : undefined,
                bottom: menuPos.bottom !== undefined ? `${menuPos.bottom}px` : undefined,
                left: `${menuPos.left}px`,
                width: `${menuPos.width}px`,
                zIndex: 9999,
              }}
              className="rounded-lg border border-line-strong bg-surface shadow-modal overflow-hidden"
            >
              {showSearch && (
                <div className="p-1.5 border-b border-line bg-surface-subtle/60">
                  <div className="relative">
                    <Search
                      className="h-3.5 w-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      strokeWidth={1.75}
                    />
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        setActiveIndex(0);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          moveActive(1);
                        } else if (e.key === 'ArrowUp') {
                          e.preventDefault();
                          moveActive(-1);
                        } else if (e.key === 'Enter') {
                          e.preventDefault();
                          if (activeIndex >= 0 && filteredOptions[activeIndex] && !filteredOptions[activeIndex].disabled) {
                            commitSelection(filteredOptions[activeIndex].value);
                          }
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          closeDropdown();
                          triggerRef.current?.focus();
                        }
                      }}
                      placeholder={searchPlaceholder}
                      className="w-full h-8 pl-8 pr-2.5 rounded border border-line bg-surface text-xs text-ink placeholder:text-ink-muted focus:outline-none focus:border-brand"
                    />
                  </div>
                </div>
              )}

              <ul
                id={listboxId}
                role="listbox"
                aria-labelledby={label ? selectId : undefined}
                className="max-h-60 overflow-y-auto py-1"
              >
                {filteredOptions.length === 0 ? (
                  <li className="px-3 py-2 text-xs text-ink-muted text-center">
                    No matching options
                  </li>
                ) : (
                  filteredOptions.map((opt, idx) => {
                    const isSelected = opt.value === currentValue;
                    const isHighlighted = idx === activeIndex;
                    return (
                      <li
                        key={`${opt.value}-${idx}`}
                        role="option"
                        aria-selected={isSelected}
                        aria-disabled={opt.disabled}
                        onMouseEnter={() => {
                          if (!opt.disabled) setActiveIndex(idx);
                        }}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          if (!opt.disabled) commitSelection(opt.value);
                        }}
                        className={`px-3 py-2 text-xs sm:text-sm flex items-center justify-between gap-2 select-none transition-colors ${
                          opt.disabled
                            ? 'text-ink-muted cursor-not-allowed opacity-60'
                            : isSelected
                              ? 'bg-brand-light text-brand font-medium cursor-pointer'
                              : isHighlighted
                                ? 'bg-surface-subtle text-ink cursor-pointer'
                                : 'text-ink hover:bg-surface-subtle cursor-pointer'
                        }`}
                      >
                        <span className="truncate">{opt.label}</span>
                        {isSelected && (
                          <Check className="h-3.5 w-3.5 shrink-0 text-brand" strokeWidth={2} />
                        )}
                      </li>
                    );
                  })
                )}
              </ul>

              {onAddNew && (
                <div className="border-t border-line bg-surface-subtle/60 p-1.5">
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      const query = searchQuery.trim();
                      closeDropdown();
                      onAddNew(query);
                    }}
                    className="w-full px-2.5 py-2 rounded-md text-left text-xs sm:text-sm font-medium text-brand hover:bg-brand-light/60 flex items-center gap-2 transition-colors"
                  >
                    <Plus className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                    <span className="truncate">
                      {searchQuery.trim() && !hasExactQueryMatch
                        ? `Add "${searchQuery.trim()}" as new ${addNewEntityName.toLowerCase()}`
                        : addNewLabel}
                    </span>
                  </button>
                </div>
              )}
            </div>,
            document.body,
          )}

        {description && !error && (
          <p className="mt-1 text-xs text-ink-secondary">{description}</p>
        )}
        {error && <p className="mt-1 text-xs text-status-errorText">{error}</p>}
      </div>
    );
  },
);
Select.displayName = 'Select';
