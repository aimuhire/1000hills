import { countryName, searchCountries, type Country } from './countries';

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Wraps the first match of `query` in <mark>, matching accent-insensitively. */
function highlight(text: string, query: string): Node[] {
    const q = fold(query.trim());
    const at = q ? fold(text).indexOf(q) : -1;
    if (at < 0) return [document.createTextNode(text)];
    const mark = document.createElement('mark');
    mark.textContent = text.slice(at, at + q.length);
    return [document.createTextNode(text.slice(0, at)), mark, document.createTextNode(text.slice(at + q.length))];
}

/** Accessible searchable dropdown (button + popup combobox/listbox). */
export function createCountryPicker(initial: string, onSelect: (iso3: string) => void) {
    const root = document.getElementById('country-picker')!;
    const button = document.getElementById('country-button') as HTMLButtonElement;
    const nameEl = document.getElementById('country-name')!;
    const codeEl = document.getElementById('country-code')!;
    const pop = document.getElementById('country-pop')!;
    const search = document.getElementById('country-search') as HTMLInputElement;
    const list = document.getElementById('country-list')!;

    let value = initial;
    let results: Country[] = [];
    let active = 0;

    const setValue = (iso3: string) => {
        value = iso3;
        nameEl.textContent = countryName(iso3);
        codeEl.textContent = iso3;
    };

    const setActive = (index: number, scroll = true) => {
        if (!results.length) return;
        active = (index + results.length) % results.length;
        list.querySelectorAll('li.active').forEach((li) => li.classList.remove('active'));
        const li = list.children[active] as HTMLElement | undefined;
        if (!li) return;
        li.classList.add('active');
        search.setAttribute('aria-activedescendant', li.id);
        if (scroll) li.scrollIntoView({ block: 'nearest' });
    };

    const render = () => {
        results = searchCountries(search.value);
        list.replaceChildren();
        if (!results.length) {
            const li = document.createElement('li');
            li.className = 'empty';
            li.textContent = 'No matching country';
            list.append(li);
            search.removeAttribute('aria-activedescendant');
            return;
        }
        results.forEach((country, i) => {
            const li = document.createElement('li');
            li.id = `country-option-${country.iso3}`;
            li.setAttribute('role', 'option');
            li.setAttribute('aria-selected', String(country.iso3 === value));
            const name = document.createElement('span');
            name.append(...highlight(country.name, search.value));
            const code = document.createElement('span');
            code.className = 'code';
            code.textContent = country.iso3;
            li.append(name, code);
            li.addEventListener('mousemove', () => active !== i && setActive(i, false));
            li.addEventListener('mousedown', (e) => e.preventDefault());
            li.addEventListener('click', () => choose(country.iso3));
            list.append(li);
        });
        const selected = search.value.trim() ? 0 : results.findIndex((c) => c.iso3 === value);
        setActive(Math.max(0, selected));
    };

    const open = () => {
        pop.hidden = false;
        button.setAttribute('aria-expanded', 'true');
        search.value = '';
        render();
        search.focus();
    };

    const close = (refocus = true) => {
        if (pop.hidden) return;
        pop.hidden = true;
        button.setAttribute('aria-expanded', 'false');
        if (refocus) button.focus();
    };

    const choose = (iso3: string) => {
        close();
        const changed = iso3 !== value;
        setValue(iso3);
        if (changed) onSelect(iso3);
    };

    button.addEventListener('click', () => (pop.hidden ? open() : close()));
    button.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            open();
        } else if (e.key.length === 1 && /\S/.test(e.key) && !e.metaKey && !e.ctrlKey) {
            // Typing on the closed button starts a search.
            e.preventDefault();
            open();
            search.value = e.key;
            render();
        }
    });
    search.addEventListener('input', render);
    search.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') setActive(active + 1);
        else if (e.key === 'ArrowUp') setActive(active - 1);
        else if (e.key === 'Home') setActive(0);
        else if (e.key === 'End') setActive(results.length - 1);
        else if (e.key === 'Enter' && results[active]) choose(results[active].iso3);
        else if (e.key === 'Escape') close();
        else if (e.key === 'Tab') close(false);
        else return;
        e.preventDefault();
    });
    document.addEventListener('pointerdown', (e) => {
        if (!root.contains(e.target as Node)) close(false);
    });

    setValue(initial);
    return {
        get value() { return value; },
        /** Changes the selection without triggering `onSelect`. */
        set: setValue,
    };
}
