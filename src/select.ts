let nextId = 0;

/**
 * Replaces a native <select> with a styled button + listbox while keeping the select as the
 * source of truth: it stays in the DOM (hidden) and receives `change`/`input` events as before.
 * Options may carry a `data-hint` shown under their label.
 */
export function enhanceSelect(select: HTMLSelectElement) {
    const id = `select-${nextId++}`;
    const wrapper = document.createElement('div');
    wrapper.className = 'picker select';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'picker-button';
    button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-expanded', 'false');
    const label = select.getAttribute('aria-label');
    if (label) button.setAttribute('aria-label', label);
    const valueEl = document.createElement('span');
    valueEl.className = 'select-value';
    button.append(valueEl);
    button.insertAdjacentHTML('beforeend', '<svg class="chevron" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 7.5l5 5 5-5" /></svg>');
    const pop = document.createElement('div');
    pop.className = 'picker-pop';
    pop.hidden = true;
    const list = document.createElement('ul');
    list.className = 'picker-list';
    list.id = `${id}-list`;
    list.setAttribute('role', 'listbox');
    list.tabIndex = -1;
    if (label) list.setAttribute('aria-label', label);
    pop.append(list);
    wrapper.append(button, pop);
    select.hidden = true;
    select.after(wrapper);

    const options = [...select.options];
    let active = select.selectedIndex;

    const refresh = () => {
        valueEl.textContent = select.selectedOptions[0]?.textContent ?? '';
        list.querySelectorAll('li').forEach((li, i) => li.setAttribute('aria-selected', String(i === select.selectedIndex)));
    };

    const setActive = (index: number) => {
        active = (index + options.length) % options.length;
        list.querySelectorAll('li').forEach((li, i) => li.classList.toggle('active', i === active));
        list.setAttribute('aria-activedescendant', `${id}-opt-${active}`);
    };

    options.forEach((option, i) => {
        const li = document.createElement('li');
        li.id = `${id}-opt-${i}`;
        li.setAttribute('role', 'option');
        const text = document.createElement('span');
        text.className = 'option-label';
        text.textContent = option.textContent;
        li.append(text);
        if (option.dataset.hint) {
            const hint = document.createElement('small');
            hint.textContent = option.dataset.hint;
            li.append(hint);
        }
        li.addEventListener('mousemove', () => active !== i && setActive(i));
        li.addEventListener('mousedown', (e) => e.preventDefault());
        li.addEventListener('click', () => choose(i));
        list.append(li);
    });

    const open = () => {
        pop.hidden = false;
        button.setAttribute('aria-expanded', 'true');
        const rect = button.getBoundingClientRect();
        const below = window.innerHeight - rect.bottom;
        pop.classList.toggle('up', below < pop.offsetHeight + 16 && rect.top > below);
        setActive(select.selectedIndex);
        list.focus();
    };
    const close = (refocus = true) => {
        if (pop.hidden) return;
        pop.hidden = true;
        button.setAttribute('aria-expanded', 'false');
        if (refocus) button.focus();
    };
    const choose = (index: number) => {
        close();
        if (index === select.selectedIndex) return;
        select.selectedIndex = index;
        refresh();
        select.dispatchEvent(new Event('input', { bubbles: true }));
        select.dispatchEvent(new Event('change', { bubbles: true }));
    };

    button.addEventListener('click', () => (pop.hidden ? open() : close()));
    button.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            open();
        }
    });
    list.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') setActive(active + 1);
        else if (e.key === 'ArrowUp') setActive(active - 1);
        else if (e.key === 'Home') setActive(0);
        else if (e.key === 'End') setActive(options.length - 1);
        else if (e.key === 'Enter' || e.key === ' ') choose(active);
        else if (e.key === 'Escape') close();
        else if (e.key === 'Tab') close(false);
        else return;
        e.preventDefault();
    });
    document.addEventListener('pointerdown', (e) => {
        if (!wrapper.contains(e.target as Node)) close(false);
    });

    refresh();
    return { refresh };
}
