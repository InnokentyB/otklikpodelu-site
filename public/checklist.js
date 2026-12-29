(() => {
  const byId = id => document.getElementById(id);
  const element = (tag, text) => {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  };
  // Only fixed action names. The page has no analytics endpoint or network access.
  const action = name => document.dispatchEvent(new CustomEvent('otklik:action', { detail: name }));
  const result = byId('result');
  const summary = byId('summary');
  const warning = byId('warning');
  let started = false;

  function field(row, label, hint) {
    const wrapper = element('label', label);
    const input = document.createElement('textarea');
    input.rows = 2;
    input.maxLength = 500;
    input.placeholder = hint;
    input.autocomplete = 'off';
    input.spellcheck = false;
    wrapper.append(input);
    row.append(wrapper);
    return input;
  }

  const rows = [1, 2, 3].map(i => {
    const row = document.createElement('div');
    const task = field(row, i + '. Требование', 'Что нужно делать?');
    const proof = field(row, 'Мой пример', 'Как я решал похожую задачу?');
    byId('pairs').append(row);
    return { task, proof };
  });

  byId('pairs').addEventListener('input', event => {
    result.hidden = true;
    summary.replaceChildren();
    warning.textContent = '';
    if (!started && event.target.value.trim()) {
      started = true;
      action('tool_start');
    }
  });

  function missing(input, message) {
    warning.textContent = message;
    input.focus();
  }

  byId('build').onclick = () => {
    const examples = [], gaps = [];
    for (const { task, proof } of rows) {
      const requirement = task.value.trim();
      const evidence = proof.value.trim();
      if (!requirement && evidence) return missing(task, 'Укажите, к какому требованию относится этот пример.');
      if (!requirement) continue;
      if (evidence) examples.push(requirement + ' — ' + evidence);
      else gaps.push(requirement + '. Уточните, что нужно уметь с первого дня и чему можно научиться на месте.');
    }
    if (!examples.length && !gaps.length) return missing(rows[0].task, 'Добавьте хотя бы одно требование из объявления.');
    summary.replaceChildren();
    for (const [heading, items] of [['Примеры для резюме', examples], ['Пока без примера', gaps]]) {
      if (!items.length) continue;
      const list = document.createElement('ul');
      for (const text of items) list.append(element('li', text));
      summary.append(element('h4', heading), list);
    }
    byId('letter-tip').hidden = !examples.length;
    copyStatus.textContent = '';
    result.hidden = false;
    result.focus();
    action('tool_result');
  };

  function enableCopy(button, source, eventName) {
    const status = element('span', '');
    status.setAttribute('role', 'status');
    button.after(status);
    button.onclick = async () => {
      const text = source.innerText;
      try {
        await navigator.clipboard.writeText(text);
        if (eventName) action(eventName);
        if (text === source.innerText) status.textContent = ' Скопировано';
      } catch {
        if (text === source.innerText) status.textContent = ' Выделите текст и скопируйте вручную.';
      }
    };
    return status;
  }
  const copyStatus = enableCopy(byId('copy-result'), summary);
  for (const quote of document.querySelectorAll('.example details[name] blockquote')) {
    const button = element('button', 'Скопировать пример');
    button.type = 'button';
    quote.after(button);
    enableCopy(button, quote, 'example_copy');
  }
  // Keep the access status readable without JS and when following a saved link.
  const access = byId('access');
  access.open = location.hash === '#access';
  if (access.open) action('early_access_intent');
  window.addEventListener('hashchange', () => {
    if (location.hash === '#access') access.open = true;
  });
  for (const details of document.querySelectorAll('.example details, #access')) {
    let wasOpen = details.open;
    details.addEventListener('toggle', () => {
      if (!wasOpen && details.open) action(details.id === 'access' ? 'early_access_intent' : 'example_open');
      wasOpen = details.open;
    });
  }
  for (const link of document.querySelectorAll('a[href="#example"]')) {
    link.addEventListener('click', () => action('example_open'));
  }
  document.querySelector('#checklist [download]').onclick = () => action('template_download');
  byId('worksheet').hidden = false;
  byId('manual').hidden = true;
})();
