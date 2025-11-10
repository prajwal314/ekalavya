const DEFAULT_API = 'http://127.0.0.1:8000';
const isFile = location.protocol === 'file:';
const isLocalhost = (location.hostname === 'localhost' || location.hostname === '127.0.0.1');
const API_BASE = isFile ? DEFAULT_API : (isLocalhost ? DEFAULT_API : `${location.origin.replace(/\/$/, '')}`);

const healthBadge = document.getElementById('healthBadge');
const topicSelect = document.getElementById('topicSelect');
const questionInput = document.getElementById('questionInput');
const askBtn = document.getElementById('askBtn');
const mcqBtn = document.getElementById('mcqBtn');
const numQuestions = document.getElementById('numQuestions');
const difficultyGroup = document.getElementById('difficultyGroup');
const chatArea = document.getElementById('chatArea');
const mcqContainer = document.getElementById('mcqContainer');
const submitAnswers = document.getElementById('submitAnswers');
const results = document.getElementById('results');

let chatHistory = [];

function clearChat() {
  chatArea.innerHTML = '';
  chatHistory = [];
  updateChatEmptyState();
}

function updateChatEmptyState() {
  const chatEmpty = document.getElementById('chatEmpty');
  if (chatArea.children.length === 0) {
    chatEmpty.style.display = 'block';
  } else {
    chatEmpty.style.display = 'none';
  }
}

function getDifficulty() {
  const checked = difficultyGroup.querySelector('input[name="difficulty"]:checked');
  return checked ? checked.value : 'Medium';
}

function formatMarkdown(text) {
  if (!text) return '';
  
  let formatted = text;
  const codeBlockPlaceholders = [];
  let placeholderIndex = 0;
  
  // Replace code blocks with placeholders first
  formatted = formatted.replace(/```(\w+)?\n?([\s\S]*?)```/g, (match, lang, code) => {
    const placeholder = `__CODE_BLOCK_${placeholderIndex}__`;
    codeBlockPlaceholders[placeholderIndex] = `<pre class="bg-slate-800 text-slate-100 p-4 rounded-lg overflow-x-auto my-3 text-sm font-mono"><code>${escapeHtml(code.trim())}</code></pre>`;
    placeholderIndex++;
    return placeholder;
  });
  
  // Replace inline code
  formatted = formatted.replace(/`([^`\n]+)`/g, '<code class="bg-slate-200 text-indigo-700 px-1.5 py-0.5 rounded text-sm font-mono">$1</code>');
  
  // Replace bold text first (to avoid conflicts)
  formatted = formatted.replace(/\*\*([^*\n]+)\*\*/g, '<strong class="font-semibold text-slate-800">$1</strong>');
  
  // Replace italic text (single asterisks that aren't part of bold)
  // Only match single * that aren't adjacent to another *
  formatted = formatted.replace(/(^|[^*])\*([^*\n]+)\*([^*]|$)/g, '$1<em class="italic">$2</em>$3');
  
  // Replace headings
  formatted = formatted.replace(/^###\s+(.+)$/gm, '<h3 class="font-semibold text-lg mt-4 mb-2 text-slate-800">$1</h3>');
  formatted = formatted.replace(/^##\s+(.+)$/gm, '<h2 class="font-bold text-xl mt-4 mb-2 text-slate-800">$1</h2>');
  formatted = formatted.replace(/^#\s+(.+)$/gm, '<h1 class="font-bold text-2xl mt-4 mb-3 text-slate-900">$1</h1>');
  
  // Process lists - replace list markers and wrap in appropriate tags
  const lines = formatted.split('\n');
  const processedLines = [];
  let currentList = [];
  let listType = null; // 'ul' or 'ol'
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    
    // Skip code block placeholders - they'll be restored later
    if (line.includes('__CODE_BLOCK_')) {
      // Close any open list before code block
      if (currentList.length > 0) {
        const tag = listType === 'ol' ? 'ol' : 'ul';
        processedLines.push(`<${tag} class="list-${listType === 'ol' ? 'decimal' : 'disc'} list-inside space-y-1 my-3 ml-4">${currentList.join('')}</${tag}>`);
        currentList = [];
        listType = null;
      }
      processedLines.push(line);
      continue;
    }
    
    const bulletMatch = line.match(/^[-*]\s+(.+)$/);
    const numberMatch = line.match(/^\d+\.\s+(.+)$/);
    
    if (bulletMatch) {
      if (listType !== 'ul') {
        // Close previous list if different type
        if (currentList.length > 0) {
          const tag = listType === 'ol' ? 'ol' : 'ul';
          processedLines.push(`<${tag} class="list-${listType === 'ol' ? 'decimal' : 'disc'} list-inside space-y-1 my-3 ml-4">${currentList.join('')}</${tag}>`);
          currentList = [];
        }
        listType = 'ul';
      }
      currentList.push(`<li class="mb-1.5">${bulletMatch[1]}</li>`);
    } else if (numberMatch) {
      if (listType !== 'ol') {
        // Close previous list if different type
        if (currentList.length > 0) {
          const tag = listType === 'ol' ? 'ol' : 'ul';
          processedLines.push(`<${tag} class="list-${listType === 'ol' ? 'decimal' : 'disc'} list-inside space-y-1 my-3 ml-4">${currentList.join('')}</${tag}>`);
          currentList = [];
        }
        listType = 'ol';
      }
      currentList.push(`<li class="mb-1.5">${numberMatch[1]}</li>`);
    } else {
      // Not a list item - close any open list
      if (currentList.length > 0) {
        const tag = listType === 'ol' ? 'ol' : 'ul';
        processedLines.push(`<${tag} class="list-${listType === 'ol' ? 'decimal' : 'disc'} list-inside space-y-1 my-3 ml-4">${currentList.join('')}</${tag}>`);
        currentList = [];
        listType = null;
      }
      processedLines.push(line);
    }
  }
  
  // Close any remaining list
  if (currentList.length > 0) {
    const tag = listType === 'ol' ? 'ol' : 'ul';
    processedLines.push(`<${tag} class="list-${listType === 'ol' ? 'decimal' : 'disc'} list-inside space-y-1 my-3 ml-4">${currentList.join('')}</${tag}>`);
  }
  
  formatted = processedLines.join('\n');
  
  // Restore code block placeholders before paragraph processing
  codeBlockPlaceholders.forEach((codeBlock, index) => {
    formatted = formatted.replace(`__CODE_BLOCK_${index}__`, codeBlock);
  });
  
  // Split by double line breaks to create paragraphs
  const paragraphs = formatted.split(/\n\n+/);
  const processedParagraphs = [];
  
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;
    
    // If it's already HTML (headings, lists, code blocks), keep as is
    if (trimmed.startsWith('<')) {
      processedParagraphs.push(trimmed);
    } else {
      // Convert single line breaks to <br> within paragraphs
      const withBreaks = trimmed.replace(/\n/g, '<br>');
      // Only wrap in <p> if it doesn't contain block-level elements
      if (!withBreaks.match(/<(h[1-6]|ul|ol|pre|li)/)) {
        processedParagraphs.push(`<p class="mb-3 leading-relaxed">${withBreaks}</p>`);
      } else {
        processedParagraphs.push(withBreaks);
      }
    }
  }
  
  formatted = processedParagraphs.join('');
  
  return formatted;
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function addChat(role, content) {
  const row = document.createElement('div');
  row.className = `flex items-start gap-3 ${role === 'assistant' ? 'mb-4' : 'mb-3'}`;
  
  if (role === 'user') {
    // User message styling
    const bubble = document.createElement('div');
    bubble.className = 'bg-indigo-600 text-white rounded-2xl rounded-tr-sm px-4 py-2.5 ml-auto max-w-[80%] shadow-sm';
    bubble.textContent = content;
    row.appendChild(bubble);
  } else {
    // Assistant message styling with better UI
    const icon = document.createElement('div');
    icon.className = 'flex-shrink-0 w-8 h-8 rounded-full bg-gradient-to-br from-emerald-400 to-emerald-600 flex items-center justify-center text-white font-semibold text-sm shadow-md';
    icon.textContent = 'AI';
    
    const messageContainer = document.createElement('div');
    messageContainer.className = 'flex-1 max-w-[85%]';
    
    const header = document.createElement('div');
    header.className = 'flex items-center gap-2 mb-1.5';
    const name = document.createElement('span');
    name.className = 'text-sm font-semibold text-slate-700';
    name.textContent = 'Assistant';
    const time = document.createElement('span');
    time.className = 'text-xs text-slate-400';
    time.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    header.appendChild(name);
    header.appendChild(time);
    
    const bubble = document.createElement('div');
    bubble.className = 'bg-gradient-to-br from-white to-slate-50 border border-slate-200 rounded-2xl rounded-tl-sm px-5 py-4 shadow-sm prose prose-sm max-w-none';
    bubble.innerHTML = formatMarkdown(content);
    
    // Ensure proper styling for all elements
    bubble.querySelectorAll('p').forEach(p => {
      if (!p.className) p.className = 'mb-2 leading-relaxed';
    });
    
    bubble.querySelectorAll('code').forEach(code => {
      if (code.parentElement.tagName === 'PRE') {
        // Code block - already styled
        return;
      }
      // Inline code
      if (!code.classList.contains('bg-slate-200')) {
        code.className = 'bg-slate-100 text-indigo-700 px-1.5 py-0.5 rounded text-sm font-mono';
      }
    });
    
    messageContainer.appendChild(header);
    messageContainer.appendChild(bubble);
    
    row.appendChild(icon);
    row.appendChild(messageContainer);
  }
  
  chatArea.appendChild(row);
  chatArea.scrollTop = chatArea.scrollHeight;
  
  // Smooth fade-in animation
  row.style.opacity = '0';
  row.style.transform = 'translateY(10px)';
  requestAnimationFrame(() => {
    row.style.transition = 'opacity 0.3s ease, transform 0.3s ease';
    row.style.opacity = '1';
    row.style.transform = 'translateY(0)';
  });
}

async function init() {
  // Health
  try {
    const res = await fetch(`${API_BASE}/health`);
    if (res.ok) {
      healthBadge.textContent = 'Backend: Online';
      healthBadge.className = 'text-sm bg-white/20 px-3 py-1 rounded-full';
    } else {
      throw new Error('health not ok');
    }
  } catch (e) {
    healthBadge.textContent = `Backend: Offline`;
    healthBadge.className = 'text-sm bg-red-600 px-3 py-1 rounded-full';
  }

  // Topics
  try {
    const res = await fetch(`${API_BASE}/topics`);
    const topics = await res.json();
    topicSelect.innerHTML = '';
    (topics || []).forEach(t => {
      const opt = document.createElement('option');
      opt.value = t;
      opt.textContent = t;
      topicSelect.appendChild(opt);
    });
  } catch (e) {
    topicSelect.innerHTML = '<option>Mathematics</option>';
  }
}

askBtn.addEventListener('click', async () => {
  const topic = topicSelect.value || 'General';
  const q = questionInput.value.trim();
  if (!q) return;

  const sys = { role: 'system', content: `You are an educational expert helping users with ${topic}.` };
  if (!chatHistory.length || chatHistory[0].role !== 'system') chatHistory.unshift(sys);

  chatHistory.push({ role: 'user', content: q });
  addChat('user', q);
  updateChatEmptyState();
  
  // Show loading state
  const loadingRow = document.createElement('div');
  loadingRow.id = 'loading-message';
  loadingRow.className = 'flex items-start gap-3 mb-4';
  const loadingIcon = document.createElement('div');
  loadingIcon.className = 'flex-shrink-0 w-8 h-8 rounded-full bg-gradient-to-br from-emerald-400 to-emerald-600 flex items-center justify-center text-white font-semibold text-sm shadow-md';
  loadingIcon.textContent = 'AI';
  const loadingBubble = document.createElement('div');
  loadingBubble.className = 'bg-slate-100 rounded-2xl rounded-tl-sm px-4 py-3';
  loadingBubble.innerHTML = '<div class="flex items-center gap-2"><div class="w-2 h-2 bg-slate-400 rounded-full animate-bounce"></div><div class="w-2 h-2 bg-slate-400 rounded-full animate-bounce" style="animation-delay: 0.2s"></div><div class="w-2 h-2 bg-slate-400 rounded-full animate-bounce" style="animation-delay: 0.4s"></div></div>';
  loadingRow.appendChild(loadingIcon);
  loadingRow.appendChild(loadingBubble);
  chatArea.appendChild(loadingRow);
  chatArea.scrollTop = chatArea.scrollHeight;

  try {
    const res = await fetch(`${API_BASE}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: chatHistory })
    });
    const data = await res.json();
    const answer = data?.content || 'No response';
    chatHistory.push({ role: 'assistant', content: answer });
    
    // Remove loading message
    const loadingMsg = document.getElementById('loading-message');
    if (loadingMsg) loadingMsg.remove();
    
    addChat('assistant', answer);
    updateChatEmptyState();
  } catch (e) {
    // Remove loading message
    const loadingMsg = document.getElementById('loading-message');
    if (loadingMsg) loadingMsg.remove();
    
    addChat('assistant', '❌ Error contacting backend. Please check your connection and try again.');
    updateChatEmptyState();
  }
});

mcqBtn.addEventListener('click', async () => {
  const q = questionInput.value.trim();
  if (!q) return;
  mcqContainer.innerHTML = '';
  results.textContent = '';
  submitAnswers.classList.add('hidden');

  const diff = getDifficulty();
  const count = Math.max(1, Math.min(10, parseInt(numQuestions.value || '5', 10)));

  const btn = mcqBtn;
  const old = btn.textContent;
  btn.textContent = `Generating ${diff} MCQs…`;
  btn.disabled = true;

  try {
    const res = await fetch(`${API_BASE}/mcqs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: q, num_questions: count, difficulty: diff })
    });
    const mcqs = await res.json();
    if (!Array.isArray(mcqs)) throw new Error('Invalid response');

    mcqs.forEach((m, idx) => {
      const wrap = document.createElement('div');
      wrap.className = 'border border-slate-200 rounded-lg p-4';
      const title = document.createElement('div');
      title.className = 'font-medium mb-2';
      title.textContent = `Q${idx + 1}: ${m.question}`;
      wrap.appendChild(title);

      const options = document.createElement('div');
      options.className = 'space-y-2';
      m.options.forEach(opt => {
        const label = document.createElement('label');
        label.className = 'flex items-center gap-2 text-sm';
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = `q_${idx}`;
        input.value = opt;
        input.className = 'text-indigo-600';
        const span = document.createElement('span');
        span.textContent = opt;
        label.appendChild(input);
        label.appendChild(span);
        options.appendChild(label);
      });
      wrap.appendChild(options);
      mcqContainer.appendChild(wrap);
    });

    submitAnswers.classList.remove('hidden');
    submitAnswers.onclick = () => {
      let correct = 0;
      mcqs.forEach((m, idx) => {
        const inputs = document.querySelectorAll(`input[name="q_${idx}"]`);
        let chosenVal = null;
        inputs.forEach(input => {
          // lock choices after submit
          input.disabled = true;
          const label = input.closest('label');
          const isCorrect = input.value === m.correct_option;
          const isChosen = input.checked;

          // reset any previous feedback styles (in case of re-submit)
          label.classList.remove(
            'bg-red-50','bg-green-50','border-red-300','border-green-300',
            'text-red-800','text-green-800','ring-1','ring-red-200','ring-green-200',
            'rounded-md','px-2','py-1'
          );

          // always highlight the correct option
          if (isCorrect) {
            label.classList.add('bg-green-50','text-green-800','rounded-md','px-2','py-1');
          }

          if (isChosen) {
            chosenVal = input.value;
            if (isCorrect) {
              correct += 1;
              label.classList.add('ring-1','ring-green-200');
            } else {
              label.classList.add('bg-red-50','text-red-800','ring-1','ring-red-200','rounded-md','px-2','py-1');
            }
          }
        });

        // per-question feedback note
        const wrap = inputs[0] ? inputs[0].closest('.border') : null;
        if (wrap) {
          let note = wrap.querySelector('.q-feedback');
          if (!note) {
            note = document.createElement('div');
            note.className = 'q-feedback mt-2 text-sm';
            wrap.appendChild(note);
          }
          if (chosenVal === m.correct_option) {
            note.textContent = 'Correct';
            note.className = 'q-feedback mt-2 text-sm text-green-700';
          } else {
            note.textContent = `Wrong. Correct answer: ${m.correct_option}`;
            note.className = 'q-feedback mt-2 text-sm text-red-700';
          }
        }
      });
      results.textContent = `You got ${correct}/${mcqs.length} correct!`;
      submitAnswers.disabled = true;
      results.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
  } catch (e) {
    results.textContent = 'Failed to generate MCQs.';
  } finally {
    btn.textContent = old;
    btn.disabled = false;
  }
});

// Clear chat button
document.getElementById('clearChat').addEventListener('click', clearChat);

// Initialize chat empty state
updateChatEmptyState();

init();
