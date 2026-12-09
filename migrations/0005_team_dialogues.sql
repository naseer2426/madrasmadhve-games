UPDATE game_state SET config = json_set(config, '$.teams', json((
  SELECT json_group_array(json_set(team.value,
    '$.dialogues', json_array(json_extract(team.value, '$.dialogue'))
  )) FROM json_each(game_state.config, '$.teams') AS team
))), version = version + 1 WHERE id = 1;
