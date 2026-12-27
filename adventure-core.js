(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WinterAdventure = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const colors = [
    { id: 'gold', name: '暖金', value: '#e7c58d' },
    { id: 'rose', name: '莓粉', value: '#e4a8b7' },
    { id: 'sage', name: '松绿', value: '#a4d1b3' },
    { id: 'ice', name: '冰蓝', value: '#a8cde9' },
  ];
  const charms = [
    {
      id: 'spark', icon: 'star', name: '口袋里的星星', clue: '一颗星星，藏着对明天的期待',
      title: '总有一点光，为你而来。',
      intro: '不用一下子照亮整片夜空。把一件小小的好事装进口袋，明天的路就会亮一点。',
      question: '如果能给明天留一份礼物，你想选什么？',
      anchor: { x: -0.19, y: 0.73, z: 0.18 },
      options: [
        { id: 'courage', label: '一点勇气', reply: '星星替你记下了：可以紧张，也可以勇敢。明天先试着迈一小步。' },
        { id: 'luck', label: '一点好运', reply: '为你存好一份好运。也许是刚好赶上的车，也许是刚好想你的人。' },
        { id: 'calm', label: '一点从容', reply: '明天不必把每一分钟填满。留一点空白，给风、给阳光，也给自己。' },
      ],
    },
    {
      id: 'bell', icon: 'bell', name: '晚风里的铃铛', clue: '小铃铛，收好今晚的小确幸',
      title: '今晚，允许自己快乐一点。',
      intro: '快乐不一定要等到很重要的日子。冬天的寻常夜晚，也值得认真奖励一下自己。',
      question: '你想怎样度过今晚？',
      anchor: { x: 0.31, y: 0.29, z: 0.23 },
      options: [
        { id: 'cocoa', label: '一杯热可可', reply: '给今天加一点甜。让手心慢慢暖起来，今天就到这里，已经很好了。' },
        { id: 'movie', label: '一部老电影', reply: '挑一部看过也喜欢的电影。有些熟悉的故事，会把人轻轻接住。' },
        { id: 'walk', label: '散一会儿步', reply: '穿暖一点，去看看路边的灯。世界没有催你，你可以慢慢走。' },
      ],
    },
    {
      id: 'letter', icon: 'letter', name: '还没寄出的信', clue: '一封信，送给那个刚好想起的人',
      title: '有些温暖，值得说出口。',
      intro: '那些陪你聊过天、一起笑过的人，让这一年不只是日历上的数字。此刻，你想起了谁？',
      question: '这一封小小的信，你想寄给谁？',
      anchor: { x: -0.48, y: -0.12, z: 0.16 },
      options: [
        { id: 'friend', label: '一个老朋友', reply: '不用等到有大事才联系。发一句“突然想起你”，也能让一段友谊重新亮起来。' },
        { id: 'family', label: '我的家人', reply: '有些牵挂一直很安静。今天可以多问一句“吃饭了吗”，也说一句“我挺好的”。' },
        { id: 'self', label: '这一年的自己', reply: '亲爱的自己：谢谢你撑过那些没说出口的时刻。你的认真，值得被好好珍惜。' },
      ],
    },
    {
      id: 'moon', icon: 'moon', name: '一小片月光', clue: '一弯月亮，替你卸下一点疲惫',
      title: '休息，不需要先获得许可。',
      intro: '月亮也不总是圆的。你不必每一天都状态满格，不必把所有事情都做得刚刚好。',
      question: '今晚，你愿意先放下哪一件事？',
      anchor: { x: 0.52, y: -0.5, z: 0.3 },
      options: [
        { id: 'perfect', label: '一定要完美', reply: '不够完美，也不妨碍你可爱。做到了这里，已经可以给自己一点掌声。' },
        { id: 'compare', label: '和别人比较', reply: '每个人都有自己的季节。你正在走的路，不需要按别人的钟表计时。' },
        { id: 'worry', label: '还没发生的担心', reply: '把明天的事先交给明天。今晚的任务只有一个：让自己睡个好觉。' },
      ],
    },
    {
      id: 'snow', icon: 'snow', name: '独一无二的雪花', clue: '一片雪花，记录今年的小小闪光',
      title: '平凡的日子，也有闪光。',
      intro: '这一年也许没有那么多盛大的瞬间。但那些微小的坚持和善意，都是你独一无二的纹路。',
      question: '回头看看，你想为哪件事夸夸自己？',
      anchor: { x: -0.29, y: -0.83, z: 0.64 },
      options: [
        { id: 'persist', label: '我没有放弃', reply: '有些日子，继续往前就已经很了不起。你比自己以为的更有力量。' },
        { id: 'kind', label: '我仍然温柔', reply: '经历过不容易，依然愿意善待别人。这份温柔，是很珍贵的礼物。' },
        { id: 'begin', label: '我试了新东西', reply: '每一次“试试看”，都让世界多开了一扇窗。谢谢你，愿意为自己创造新可能。' },
      ],
    },
    {
      id: 'heart', icon: 'heart', name: '藏起来的心意', clue: '一颗爱心，留给接下来的日子',
      title: '把喜欢的生活，慢慢过出来。',
      intro: '不必等一个崭新的自己，才开始过喜欢的生活。从一顿饭、一次见面、一个小计划开始就好。',
      question: '接下来的日子，你想多留一点什么？',
      anchor: { x: 0.24, y: -1.08, z: 0.66 },
      options: [
        { id: 'company', label: '陪伴的时间', reply: '把“改天见”变成一个具体的日子。认真相见，是给彼此最好的礼物。' },
        { id: 'curiosity', label: '好奇的心情', reply: '去听一首陌生的歌，走一条没走过的路。生活里，仍有许多等你发现的小惊喜。' },
        { id: 'space', label: '自己的空间', reply: '留一段不用回应任何人的时间。你可以安静，也可以快乐地做自己。' },
      ],
    },
  ];

  function emptyState() {
    return { version: 1, choices: {}, giftOpened: false, wish: null };
  }

  function validWish(wish) {
    if (!wish || typeof wish.text !== 'string' || !colors.some((color) => color.id === wish.color)) return null;
    const text = wish.text.trim();
    if (!text || Array.from(text).length > 60) return null;
    return { text, color: wish.color };
  }

  function normalizeState(raw) {
    const state = emptyState();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.version !== 1) return state;
    if (raw.choices && typeof raw.choices === 'object' && !Array.isArray(raw.choices)) {
      charms.forEach((charm) => {
        if (Object.prototype.hasOwnProperty.call(raw.choices, charm.id) &&
            charm.options.some((option) => option.id === raw.choices[charm.id])) {
          state.choices[charm.id] = raw.choices[charm.id];
        }
      });
    }
    state.giftOpened = Object.keys(state.choices).length === charms.length && raw.giftOpened === true;
    state.wish = validWish(raw.wish);
    return state;
  }

  function choose(state, id, optionId) {
    const next = normalizeState(state);
    const charm = charms.find((item) => item.id === id);
    if (charm && charm.options.some((option) => option.id === optionId)) next.choices[id] = optionId;
    return next;
  }

  function countCollected(state) {
    return Object.keys(normalizeState(state).choices).length;
  }

  function nextCharm(state) {
    const valid = normalizeState(state);
    return charms.find((charm) => !valid.choices[charm.id]) || null;
  }

  function openGift(state) {
    const next = normalizeState(state);
    if (countCollected(next) === charms.length) next.giftOpened = true;
    return next;
  }

  function saveWish(state, text, color) {
    const next = normalizeState(state);
    if (text === null) next.wish = null;
    else {
      const wish = validWish({ text, color });
      if (!wish) throw new RangeError('请写下 1–60 个字的心愿，并选择一种颜色。');
      next.wish = wish;
    }
    return next;
  }

  function resetExploration(state) {
    const next = emptyState();
    next.wish = normalizeState(state).wish;
    return next;
  }

  return { charms, colors, emptyState, normalizeState, choose, countCollected, nextCharm, openGift, saveWish, resetExploration };
});
