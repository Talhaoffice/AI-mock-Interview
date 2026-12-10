<?php

return [
    'model' => env('GEMINI_MODEL', 'gemini-3.5-flash-lite'),
    'temperature' => (float) env('GEMINI_TEMPERATURE', 0),
    'prompt_version' => 'technical-answer-v1',
    'reference_prompt_version' => 'technical-answer-v2',
    'skills' => [
        'A_GETPOST' => 'API Design',
        'A_REST' => 'API Design',
        'A_PKEY' => 'SQL',
        'A_ENCAP' => 'OOP',
        'B_API' => 'API Design',
        'B_INDEX' => 'SQL',
        'B_ARRAY' => 'Data Structures',
        'B_GIT' => 'Git',
        'C_AUTH' => 'Web Security',
        'C_JOIN' => 'SQL',
        'C_VDOM' => 'React',
        'C_MIDDLEWARE' => 'Laravel',
    ],
    'keywords' => [
        'react' => ['component', 'state', 'props', 'hook', 'useeffect', 'usestate', 'virtual dom', 'render', 'jsx', 'redux', 'context', 'lifecycle', 'memo', 'event'],
        'javascript' => ['function', 'closure', 'promise', 'async', 'await', 'scope', 'prototype', 'event loop', 'callback', 'variable', 'object', 'array', 'es6', 'dom'],
        'php' => ['variable', 'function', 'class', 'object', 'array', 'composer', 'namespace', 'trait', 'interface', 'pdo', 'session', 'cookie', 'exception'],
        'laravel' => ['artisan', 'eloquent', 'migration', 'controller', 'model', 'middleware', 'route', 'blade', 'service provider', 'request', 'orm', 'validation'],
        'sql' => ['select', 'table', 'database', 'query', 'join', 'primary key', 'foreign key', 'index', 'where', 'group by', 'insert', 'update', 'normalize'],
        'node' => ['express', 'npm', 'module', 'stream', 'buffer', 'event', 'async', 'callback', 'middleware', 'server', 'http', 'api', 'json'],
        'css' => ['flexbox', 'grid', 'responsive', 'media query', 'selector', 'box model', 'margin', 'padding', 'animation', 'transform'],
        'general' => ['system', 'data', 'structure', 'algorithm', 'performance', 'security', 'test', 'optimization', 'architecture', 'interface'],
        // Study 2 additions, fixed before scoring
        'oop' => ['class', 'object', 'method', 'private', 'property'],
        'data structures' => ['array', 'linked list', 'node', 'pointer', 'memory'],
        'git' => ['commit', 'push', 'repository', 'branch', 'version'],
        'web security' => ['authentication', 'authorization', 'permission', 'token', 'password'],
    ],
];
