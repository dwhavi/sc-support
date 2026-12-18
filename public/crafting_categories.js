// 제작도감 탐색 분류. 기본 분류는 원본 Output.Type, 방어구 무게는 Output.Subtype을 사용한다.
(function (root) {
  const groups = [
    { id: 'armor', label: '방어구', chips: [
      ['helmet-light', '헬멧 경량'], ['helmet-medium', '헬멧 중형'], ['helmet-heavy', '헬멧 중량'], ['helmet', '기타 헬멧'],
      ['torso-light', '몸통 경량'], ['torso-medium', '몸통 중형'], ['torso-heavy', '몸통 중량'], ['torso', '기타 몸통'],
      ['arms-light', '팔 경량'], ['arms-medium', '팔 중형'], ['arms-heavy', '팔 중량'], ['arms', '기타 팔'],
      ['legs-light', '다리 경량'], ['legs-medium', '다리 중형'], ['legs-heavy', '다리 중량'], ['legs', '기타 다리'],
      ['backpack', '백팩'], ['undersuit', '언더슈트'],
    ] },
    { id: 'personal', label: '개인 화기', chips: [
      ['pistol', '권총'], ['smg', '기관단총'], ['rifle', '소총'], ['sniper', '저격소총'], ['shotgun', '산탄총'],
      ['lmg', '경기관총'], ['hmg', '중기관총'], ['crossbow', '석궁'], ['attachment', '화기 부착물'], ['weapon', '기타 화기'],
    ] },
    { id: 'ship', label: '함선 장비', chips: [
      ['gun', '함선 무기'], ['power', '동력원'], ['cooler', '쿨러'], ['shield', '실드'], ['radar', '레이더'],
      ['quantum', '퀀텀 드라이브'], ['mining', '채광 레이저·모듈'], ['salvage', '샐비지 모듈'],
      ['tractor', '트랙터 빔·샐비지 헤드'], ['docking', '도킹 칼라'],
    ] },
    { id: 'other', label: '기타', chips: [
      ['clothing', '의류'], ['cargo', '화물·컨테이너'], ['misc', '기타 아이템'], ['unknown', '유형 미분류'],
    ] },
  ];
  const armorParts = new Map([
    ['Char_Armor_Helmet', 'helmet'], ['Char_Armor_Torso', 'torso'], ['Char_Armor_Arms', 'arms'], ['Char_Armor_Legs', 'legs'],
  ]);
  const armorWeights = new Map([['Light', 'light'], ['Medium', 'medium'], ['Heavy', 'heavy']]);
  const shipTypes = new Map([
    ['WeaponGun', 'gun'], ['PowerPlant', 'power'], ['Cooler', 'cooler'], ['Shield', 'shield'], ['Radar', 'radar'],
    ['QuantumDrive', 'quantum'], ['WeaponMining', 'mining'], ['MiningModifier', 'mining'], ['SalvageModifier', 'salvage'],
    ['SalvageHead', 'tractor'], ['TractorBeam', 'tractor'], ['DockingCollar', 'docking'],
  ]);
  function classify({ t, s, k }) {
    const part = armorParts.get(t);
    if (part) {
      const weight = armorWeights.get(s);
      return ['armor', weight ? `${part}-${weight}` : part];
    }
    if (t === 'Char_Armor_Backpack') return ['armor', 'backpack'];
    if (t === 'Char_Armor_Undersuit') return ['armor', 'undersuit'];
    if (t === 'WeaponAttachment') return ['personal', 'attachment'];
    if (t === 'WeaponPersonal') {
      // WeaponPersonal.Subtype은 크기(Small/Medium/Large)다. 원본 Output.Class의 검증된 종류 토큰만 쓴다.
      const kind = /^[^_]+_(pistol|smg|rifle|sniper|shotgun|lmg|hmg|crossbow)_/i.exec(k || '')?.[1].toLowerCase();
      return ['personal', kind || 'weapon'];
    }
    if (shipTypes.has(t)) return ['ship', shipTypes.get(t)];
    if (typeof t === 'string' && t.startsWith('Char_Clothing_')) return ['other', 'clothing'];
    if (t === 'Cargo' || t === 'Container') return ['other', 'cargo'];
    return ['other', t === 'Misc' ? 'misc' : 'unknown'];
  }
  const labels = new Map(groups.flatMap(({ label, chips }) => chips.map(([id, chip]) => [id, [label, chip]])));
  const labelFor = chip => labels.get(chip)?.join(' ') || '';
  const ammoOptions = [
    ['ballistic', '실탄'], ['energy', '에너지'], ['both', '실탄·에너지'], ['unknown-ammo', '탄종 미확인'],
  ];
  const ammoLabel = new Map(ammoOptions);
  function ammoOf(item) {
    if (item.t !== 'WeaponPersonal') return null;
    const ammo = item.eq?.ammo;
    return ammoLabel.has(ammo) ? ammo : 'unknown-ammo';
  }
  const api = { groups, classify, labelFor, ammoOptions, ammoLabel, ammoOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CraftingCategories = api;
})(typeof window !== 'undefined' ? window : globalThis);
