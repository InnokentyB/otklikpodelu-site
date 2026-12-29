import test from 'node:test';
import assert from 'node:assert/strict';
import {review} from '../public/checklist.js';

const direct={task:'Внедрение', level:'direct', proof:'Сократила срок с 24 до 16 дней.'};
const related={task:'2 года коммерческой автоматизации',level:'related',proof:'12 тестов в учебном проекте.'};
const gap={task:'Подписывать контракты',level:'none',proof:'Контракты подписывал отдел продаж.'};

test('only explicit direct experience can enter resume, with job requirements kept separate',()=>{
  const questions='Можно ли работать из Португалии?\nКак часто бывают дежурства?';
  const r=review([direct,related,gap],questions);
  assert.deepEqual(r.direct,[{task:direct.task,proof:direct.proof}]);
  assert.deepEqual(r.related,[{task:related.task,proof:related.proof}]);
  assert.equal(r.gaps.length,1);
  assert.ok(r.gaps[0].includes(gap.task));
  assert.deepEqual(r.questions,questions.split('\n'));
  assert.deepEqual(review([related,gap],'').direct,[]);
});
test('no automatic assumption of fit or omission of incomplete entries',()=>{
  for(const [row,field] of [[{...direct,task:'  '},'task'],[{...direct,level:''},'level'],
    [{...direct,level:'invented'},'level'],[{...direct,proof:' '},'proof'],[{...related,proof:''},'proof']]){
    const {error}=review([{},row],'');
    assert.equal(error.field,field);
    assert.equal(error.index,1);
  }
  assert.equal(review([{}],' ').error.field,'task');
  assert.deepEqual(review([{}],'Оклад от 68 000 € без бонуса').questions,['Оклад от 68 000 € без бонуса']);
  assert.deepEqual(review([{...gap,proof:''}],'').direct,[]);
});

test('clearing a selected row does not block the rest of the worksheet',()=>{
  const cleared={level:'direct',task:'  ',proof:''};
  assert.deepEqual(review([direct,cleared],''),review([direct],''));
  assert.ok(review([cleared],'').error);
});
