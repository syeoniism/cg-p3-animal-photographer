# 60초 동물 사진사

컴퓨터그래픽스 Project 3 (three.js 트랙)

60초 동안 마을을 돌아다니는 동물 15마리(9종)를 필름 10장으로 찍는 아케이드 게임입니다. 사진마다 **크기, 구도, 잘림, 가림**을 계산해서 점수를 줍니다. 판정 과정은 "어떤 원리일까?" 모드(P 키)에서 화면 위에 그대로 그려 볼 수 있습니다.

## 실행 방법

브라우저는 `file://`로 연 페이지에서 모델 파일을 읽지 못하므로 로컬 서버가 필요합니다. 인터넷 연결도 필요합니다(three.js 0.170.0을 CDN에서 받음).

```bash
# 이 README가 있는 폴더에서
python -m http.server 8000
```

브라우저(Chrome 권장)에서 http://localhost:8000/web/ 을 열고, 제목 화면에서 **시작**(또는 Enter)을 누릅니다. 소리는 브라우저 정책 때문에 첫 클릭이나 키 입력 뒤부터 납니다.

| 주소 | 용도 |
|---|---|
| `/web/` | 게임 (제목 화면 → 60초 라운드 → 결과 화면) |
| `/web/?free` | 자유 모드: 시간·필름 제한 없이 찍고 점수만 확인 |
| `/web/?debug` | 콘솔에 `game` 노출. `game.benchmark(200)`으로 가림 판정 격자 가속 성능 비교 |

## 조작

| 입력 | 동작 |
|---|---|
| W A S D | 이동 (카메라 기준) |
| Shift | 달리기 |
| **마우스 오른쪽 버튼 누른 채** | 뷰파인더: 1인칭 시점, 줌(시야각 50° → 28°), 3분할선 |
| 뷰파인더에서 마우스 이동 | 둘러보기 |
| **뷰파인더에서 왼쪽 클릭 / Space** | 사진 찍기 (필름 1장 사용) |
| **P** | "어떤 원리일까?" 켜기·끄기 (뷰파인더를 열면 판정 과정을 실시간으로 그림) |
| Enter | 시작, 한 판 더 |
| 왼쪽 드래그 / 휠 | 카메라 회전 / 확대·축소 (뷰파인더 밖) |
| 왼쪽 클릭 | 땅이나 미니맵을 누르면 그곳으로 걸어감 |
| F / E | 공 던지기 (강아지가 물어 옴) / 손 흔들기 |
| M | 소리 끄기·켜기 |
| B | 충돌 상자 보기 |

## 규칙과 점수

- 한 판은 **60초, 필름 10장**입니다. 필름을 다 쓰거나 시간이 끝나면 결과 화면에 총점과 베스트 3장이 나옵니다. 최고 점수는 브라우저에 저장됩니다.
- 사진 한 장의 점수는 화면에 들어온 동물마다 계산하고, 가장 높은 동물이 주인공이 됩니다.

```
기본 점수 = 100 × C잘림 × C크기 × C구도 × C가림        (0 ~ 100)
점수      = 기본 점수 × 희귀도 배수
```

| 계수 | 계산 |
|---|---|
| C잘림 | 화면 사각형 R 중 화면 [−1, 1]² 안에 들어온 넓이 비율. 0.3 미만이면 "피사체 없음" |
| C크기 | 화면 차지 비율이 8~25%면 1, 0.5% 이하면 0, 너무 크면 감소 |
| C구도 | R 중심과 가장 가까운 3분할 교차점 사이 거리. 교차점이면 1, 화면 한가운데면 0.5 |
| C가림 | 동물 위 샘플 점 5개 중 안 가려진 비율 |

- 팝업에 가장 낮은 계수 기준으로 한 줄 조언이 나옵니다 (잘렸어요 / 너무 작아요 / 교차점에 맞춰 보세요 / 가려졌어요).
- **보너스:** 인생샷(기본 점수 90 이상) +200, 단체샷(30점 넘는 동물 2마리 이상) ×1.5, 액션샷(공을 물고 오는 강아지) +100
- 찍은 종류 수(n/9)가 HUD와 결과 화면에 나옵니다.

### 동물 15마리 / 9종

| 등급 (배수) | 동물 | 행동 |
|---|---|---|
| 흔함 ×1 | 강아지 1, 병아리 4, 토끼 3 | 강아지는 인사·따라오기·공 물어 오기, 병아리는 무리 지어 다님, 토끼는 빠르게 깡충 |
| 보통 ×1.5 | 고양이 2, 앵무새 1, 돼지 1 | 고양이는 느리고 다가오지 않음, 앵무새는 자주 방향을 바꿈, 돼지는 거의 안 움직임 |
| 희귀 ×2 | 여우 1, 사슴 1 | 가까이 가면(여우 6 m, 사슴 8 m) 도망 |
| 희귀 ×3 | 판다 1 | 20초마다 10초만 남동쪽에 나타남 (HUD에 글자로 알림) |

## 핵심 CG 기법: 사진 판정 (`web/photo.js`)

three.js의 `Vector3.project`, `Frustum`, `Raycaster`, `Ray.intersectBox` 같은 내장 판정은 쓰지 않고 직접 구현했습니다. three.js에서 가져다 쓰는 것은 행렬 값(`projectionMatrix`, `matrixWorldInverse`)과 동물 상자(`Box3.setFromObject`)뿐입니다.

1. **투영 (W09):** 동물 AABB 꼭짓점 8개에 투영·뷰 행렬을 곱해 클립 좌표 (x, y, z, w)를 구하고, w로 나눠 NDC로 바꿉니다. 그 최소·최대가 화면 사각형 R입니다. near 평면(w = near)을 가로지르는 상자 모서리는 그 평면에서 잘라 씁니다. w ≤ 0인 점을 그대로 나누면 부호가 뒤집혀 R이 엉뚱하게 커지기 때문입니다.
2. **잘림·크기·구도 (W09 클리핑):** R과 화면 [−1, 1]²의 겹친 넓이, 화면 차지 비율, R 중심과 3분할 교차점 (±1/3, ±1/3) 사이 거리
3. **가림 (W10):** 카메라에서 동물 샘플 점 5개로 ray를 쏘고, 건물·나무 충돌 상자와 **slab 방법**으로 교차 검사합니다. 동물보다 앞에서 맞으면 가려진 것입니다. 화면 밖 동물은 ray를 쏘기 전에 먼저 제외합니다.
4. **균일 격자 가속:** 바닥을 8 m 칸으로 나눠 칸마다 걸친 상자 목록을 미리 만들고, ray가 지나가는 칸만 **2D DDA**(Amanatides & Woo)로 따라가며 그 칸의 상자만 검사합니다. 결과는 전부 검사와 같습니다.

### 검증 결과

| 항목 | 결과 |
|---|---|
| 교차점·적당한 크기·안 가려짐으로 찍기 | 15마리 모두 기본 점수 92~96 (기준 80 이상) |
| 2 m 벽으로 완전히 가리기 | 15/15 0점 |
| 동물을 등지고 찍기 | 15/15 "피사체 없음" |
| R이 동물 메시를 감싸는지 | 15/15, 투영한 정점 전부 R 안 |
| 셔터 1회 판정 시간 (15마리 전체, 120개 시점) | 중앙값 0.04 ms, 최대 0.12 ms (기준 2 ms) |
| 격자 가속 (동물을 겨눈 시점 60개, 충돌 상자 107개) | 상자 검사 수 줌 28°: 1,743 → 88번, 50°: 2,479 → 141번 / 시간 0.111 → 0.076 ms, 0.195 → 0.100 ms |
| 격자 정확성 (무작위 시점 600개) | 샘플별 가림 결과가 전부 검사와 100% 같음 |

## 접근성

- 색만으로 알리지 않습니다. 원리 보기는 색과 함께 모양(★ 주인공, ● R 중심, ◎ 교차점, ○ 안 가려짐, ✕ 가려짐)과 글자를 같이 씁니다. 남은 시간 10초는 "곧 끝나요" 글자로도 알립니다.
- 소리만으로 알리지 않습니다. 징글이 나오는 순간(시작, 인생샷, 끝)에는 항상 화면 글자가 함께 나와서 소리를 꺼도(M) 플레이할 수 있습니다.
- 화면 플래시, 깜빡임, 흔들림이 없습니다. 셔터는 테두리가 안쪽으로 접혔다 펴지는 효과이고, `prefers-reduced-motion`이면 이것도 끕니다.

## 코드 구조 (P3에서 추가·수정한 파일)

| 파일 | 내용 |
|---|---|
| `web/photo.js` | 사진 판정: 투영·클리핑, 잘림·크기·구도, slab ray–AABB 가림, 균일 격자 가속 |
| `web/principle.js` | "어떤 원리일까?" 오버레이: R, 교차점, 가림 샘플, 계수를 대입한 공식 |
| `web/round.js` | 60초 라운드, 필름, 보너스, 점수 팝업, 결과 화면 |
| `web/main.js` | 동물 15마리 배치, 뷰파인더, 셔터와 캡처, 판다 출몰, 라운드 연결 |
| `web/actors.js` | 팩의 `Dog` 상태 기계를 동물 성격(속도, 멈춤, 다가옴, 도망)에 따라 재사용 |
| `scene.json` | 희귀도, 9종 성격, 15마리 집 위치 |
| `assets/sounds/sounds.json` | 셔터음, 징글 추가 |

에셋 출처와 라이선스는 `ASSETS.md`에 있습니다 (모델·효과음 모두 CC0, 일부 코드로 만든 소리는 MIT).

---

# 부록: P3 Starter Pack 원본 안내

아래는 이 작품의 바탕이 된 P3 Starter Pack의 원래 설명입니다. Python 트랙은 이 작품에서 쓰지 않았습니다.

P3에서 3D 작품을 만들 때 출발점으로 쓰는 팩입니다. 들어 있는 것:

- **에셋:** Kenney 키트 7개(모델 622개), HDRI 3장, PBR 텍스처 4세트, 효과음 22개(게임에 사용)와 효과음 라이브러리 489개(`assets/sounds/library/SOUNDS.md`)
- **실행되는 예제 장면:** 도로로 둘러싸인 공원, 양옆 주택가, 동서쪽 상점가가 있는 작은 마을입니다. 캐릭터를 움직이면 강아지가 다가와 반갑게 인사하고, 공을 던지면 물어 옵니다. 마우스로 물체를 고르거나 땅을 눌러 걸어갈 수 있고, 집과 나무에 부딪힙니다. 오른쪽 위에는 미니맵이 있습니다
- **두 가지 구현:** Python + OpenGL 트랙과 three.js(WebGL) 트랙. 둘 중 프로젝트에 맞는 쪽을 고르세요

| Python + PyOpenGL | three.js |
|---|---|
| ![python](docs/python.png) | ![web](docs/web.png) |

### 1. 트랙 고르기

두 트랙은 같은 `scene.json`을 읽고, 같은 기능과 같은 강아지 행동을 구현합니다. 중간에 트랙을 바꿔도 장면은 그대로 옮겨집니다.

| | Python + PyOpenGL (`python/`) | three.js (`web/`) |
|---|---|---|
| 렌더링 | 직접 작성한 GLSL 셰이더 (Blinn-Phong, shadow map, skinning) | three.js가 처리 (PBR, HDRI 환경광, 그림자) |
| 장점 | 파이프라인 전체가 내 코드. 수업에서 배운 알고리즘을 직접 구현하기 좋음 | 적은 코드로 보기 좋은 결과. 브라우저 링크로 바로 시연 |
| 이런 프로젝트에 | 셰이더 효과, 직접 만든 shadow/texture/BVH/CSG, 렌더링 기법 비교 | 상호작용이 많은 작품, 게임, 웹 전시, 많은 에셋과 애니메이션 |
| 필요한 것 | Python 3.10 이상, uv | 웹 브라우저, 로컬 서버(Python 하나면 됨), 인터넷(three.js를 CDN에서 받음) |

### 2. 실행

#### Python 트랙

```bash
cd python
uv sync          # 처음 한 번: pygame-ce, PyOpenGL, numpy 설치
uv run main.py
```

#### three.js 트랙

브라우저는 보안 때문에 `file://`로 연 페이지에서 모델 파일을 읽지 못합니다. 그래서 로컬 서버가 필요합니다.

```bash
# P3-Starter-Pack 폴더(이 README가 있는 곳)에서
python -m http.server 8000
```

브라우저에서 http://localhost:8000/web/ 을 엽니다. VS Code Live Server를 써도 됩니다. 이때도 서버의 루트는 `P3-Starter-Pack` 폴더여야 합니다(`web/`은 `../assets`, `../scene.json`을 읽습니다).

#### 조작 (두 트랙 같음)

| 키 | 동작 |
|---|---|
| W A S D | 이동 (카메라 기준 방향) |
| Shift | 달리기 |
| F | 공 던지기 (카메라가 보는 쪽으로) |
| E | 손 흔들기 |
| 마우스 왼쪽 클릭 | 물체 선택(노랗게 빛남), 땅이나 미니맵을 누르면 그곳으로 걸어감 |
| 마우스 왼쪽 드래그 | 카메라 회전 |
| 휠 | 확대, 축소 |
| B | 충돌 영역(collider) 보기 |
| M | 소리 끄기, 켜기 |
| F12 | 스크린샷 |
| Esc | 종료 (Python) |

### 3. 기본으로 구현된 것

- **glTF(GLB) 불러오기:** 노드 계층, base color(색 값과 텍스처). Python 트랙은 `gltf.py`에 로더를 직접 구현했습니다(외부 라이브러리 없음).
- **애니메이션:** 노드 TRS keyframe 보간(위치, 크기는 선형, 회전은 slerp), 동작 사이 cross-fade
- **GPU skinning:** 사람 캐릭터는 skinned mesh입니다(관절 7개). 강아지는 부위별 rigid 애니메이션입니다.
- **조명:** 태양(directional light), 거리 안개, ACES tone mapping. 주변광은 Python 트랙이 하늘과 땅 색의 hemisphere ambient와 Blinn-Phong, three.js 트랙이 HDRI 환경광과 PBR(MeshStandardMaterial)
- **그림자:** 플레이어를 따라다니는 shadow map(2048²). Python 트랙은 3×3 PCF를 셰이더에 직접 구현, three.js 트랙은 PCFSoftShadowMap
- **3인칭 카메라:** 플레이어를 부드럽게 따라가는 orbit 카메라
- **충돌:** 집, 차, 울타리는 AABB를 바닥에 투영한 사각형, 나무는 줄기 크기의 원. 캐릭터(원)를 밀어내는 방식이라 벽을 따라 미끄러집니다(`physics.py` `push_out`, `physics.js` `pushOut`). 꽃, 풀, 길처럼 낮은 물체는 막지 않습니다.
- **공:** 중력과 semi-implicit Euler 적분, 땅과 벽에서 튀기(반발 계수), 굴러가며 느려지기(마찰)
- **마우스 picking:** 화면 좌표에서 카메라 ray를 만들고 모든 물체의 AABB와 slab 방법으로 교차 검사. 가장 가까운 물체를 고르고, 땅이 더 가까우면 그 점으로 걸어갑니다(클릭 이동). 벽에 막혀 0.6초 동안 못 가면 멈춥니다.
- **미니맵 HUD:** 위에서 내려다보는 직교 카메라로 장면을 한 번 더 그려 오른쪽 위 viewport(240×240 px, 가로세로 48 m)에 넣습니다. `glViewport`와 `glScissor`(three.js는 `setViewport`, `setScissor`)로 그리는 영역을 제한하고, 북쪽이 위입니다. 노란 화살표는 플레이어, 흰 선은 카메라 시야, 주황 점은 강아지, 빨간 점은 공, 초록 고리는 클릭 이동 목표입니다. Python 트랙은 지도 안에 걸치는 물체만 그리고(AABB culling), three.js는 frustum culling이 자동입니다.
- **효과음:** 발소리(잔디와 포장도로를 구별), 공 던지기, 공 튀기기(땅, 벽), 강아지 짖기, 선택과 이동 클릭. 소리마다 세계 좌표가 있어 거리에 따라 작아지고(inverse 거리 모델) 좌우로 나뉩니다(equal-power panning). 귀는 캐릭터 머리에 두고 카메라 방향으로 돌립니다. 소리 목록과 음량은 `assets/sounds/sounds.json`.
- **강아지 행동:** 아래 상태 기계

#### 강아지 상태 기계 (`python/actors.py`, `web/actors.js`)

```
WANDER ──플레이어가 6 m 안──▶ NOTICE ──0.5초──▶ APPROACH ──1.5 m까지 접근──▶ GREET ──2.6초──▶ FOLLOW
  ▲  (집 주변 산책)          (멈춰서 쳐다봄)      (달려옴)                (깡충 3번, 춤추며 한 바퀴)   (졸졸 따라옴)
  │                                                                                              │
  └────────────────────────── 플레이어가 11 m 넘게 멀어짐 (Shift로 달려 따돌리기) ───────────────────┘

공을 던지면 (어느 상태에서든, 플레이어가 11 m 안에 있으면)
  CHASE ──공이 멈추고 입이 닿음──▶ RETURN ──플레이어 앞 1.5 m──▶ DROP ──1초──▶ FOLLOW
  (공을 쫓아 달림)                 (입에 물고 달려옴)              (내려놓고 꼬리 흔들기)
```

- 반경과 속도는 `Dog` 클래스 맨 위 상수입니다. 바꿔 가며 느낌을 조절해 보세요.
- 이벤트는 observer 패턴으로 연결합니다. 강아지가 인사를 시작하면 `on_greet`(JS는 `onGreet`), 플레이어가 공을 던지면 `on_throw`(`onThrow`)에 등록된 함수가 불립니다. 예제는 이것으로 플레이어가 손을 흔들게 하고, 강아지가 공을 쫓게 합니다.
- 효과음도 같은 방식입니다. `on_step`, `on_hit`(공), `on_bark`에 소리를 내는 함수를 등록했을 뿐이라, 게임 코드는 소리를 모릅니다. 새 소리를 붙이려면 이벤트에 함수 하나를 더 등록하면 됩니다.
- 한 번 인사한 뒤에는 따라다니기만 합니다. 멀리 떠났다가 다시 오면 또 인사합니다.

### 4. 장면 바꾸기: `scene.json`

```jsonc
{
  "kitScale": { "mini-characters": 2.2, "cube-pets": 0.55, "city-kit-suburban": 6.0, "car-kit": 1.4,
                "nature-kit": 3.0, "city-kit-roads": 8.0, "city-kit-commercial": 8.0 },
  "ground": { "size": 160, "color": "#7cb85a" },          // 색은 sRGB hex
  "sun": { "direction": [-0.45, -1.0, -0.35], "color": [1.0, 0.95, 0.85], "intensity": 2.0 },
  "player": { "model": "mini-characters/character-female-b.glb", "pos": [0, 0, 6], "rotY": 0 },
  "dog": { "model": "cube-pets/animal-dog.glb", "pos": [10, 0, -6], "home": [10, 0, -6], "wanderRadius": 4 },
  "props": [
    { "model": "city-kit-roads/road-straight.glb", "pos": [-8, -0.08, -16], "rotY": 0 },
    { "model": "city-kit-suburban/building-type-a.glb", "pos": [-48, 0, -27], "rotY": 0 },
    { "model": "nature-kit/tree_oak.glb", "pos": [12, 0, 3], "rotY": 40, "scale": 1.1 }
  ]
}
```

- 단위는 미터, y가 위쪽입니다. `rotY`는 y축 회전(도), `scale`은 키트 배율에 곱해집니다.
- 모델 경로는 `assets/models/` 아래 상대 경로입니다. 각 키트의 `Preview.png`에서 모델을 고르세요.
- **마을 격자:** 도로 타일 한 장이 8 m입니다. 타일 중심을 8의 배수 좌표에 두면 이어집니다. 차도 높이를 땅과 맞추려고 도로 타일은 `y = -0.08`에 둡니다(인도는 8 cm 높게 올라옵니다). `road-straight`는 `rotY` 0이면 동서 방향, 90이면 남북 방향입니다.
- **충돌 규칙:** 길, 타일처럼 낮은 것은 막지 않고, 나무, 가로등, 표지판, 파라솔은 줄기나 기둥만 막습니다(`physics.py`의 `SKIP`, `POLES`).
- **다른 장면 파일:** `CG_SCENE=my_scene.json uv run main.py`, 웹은 `?scene=my_scene.json`. 팩 폴더 기준 경로입니다.
- 캐릭터는 `mini-characters/character-*.glb` 20명 중에서, 강아지 자리에는 `cube-pets/animal-*.glb` 24종 중 아무거나 넣을 수 있습니다(애니메이션 이름이 같습니다).

### 5. 코드 구조

#### `python/`

| 파일 | 내용 |
|---|---|
| `main.py` | 창, 입력, 게임 루프 |
| `gltf.py` | GLB 파서, 노드 계층, skin, 애니메이션 샘플링과 cross-fade (GL 코드 없음) |
| `renderer.py` | OpenGL 3.3 core: VAO 업로드, 셰이더, shadow map, AABB 선 그리기 |
| `scene.py` | `scene.json` 읽기, `Instance`(위치, 회전, 크기, AABB), collider 만들기, 코드로 만든 바닥과 공 |
| `physics.py` | 충돌(원 밀어내기), 공 물리, 마우스 ray와 AABB, 땅 교차 |
| `minimap.py` | 미니맵: 두 번째 카메라, viewport와 scissor, 아이콘, 지도 클릭 |
| `sound.py` | 효과음: pygame.mixer, 거리 감쇠, 좌우 패닝, 녹화용 믹스 |
| `camera.py` | perspective, look-at, ortho 행렬과 3인칭 카메라 |
| `actors.py` | `Player`, `Dog` (상태 기계) |

#### `web/`

| 파일 | 내용 |
|---|---|
| `index.html` | import map(three.js 0.170.0), 화면 안내 |
| `main.js` | 렌더러, 조명, HDRI, 모델 배치, 카메라, 입력, picking, 루프 |
| `actors.js` | `Animator`(AnimationMixer 감싸기), `Player`, `Dog` |
| `physics.js` | `physics.py`와 같은 충돌, 공, picking |
| `minimap.js` | `minimap.py`와 같은 미니맵. 아이콘은 layer 1에 두어 미니맵 카메라만 그림 |
| `sound.js` | `sound.py`와 같은 효과음. `THREE.AudioListener`, `THREE.PositionalAudio`. 브라우저는 첫 클릭이나 키 입력 뒤에 소리를 켭니다 |

#### 시연 각본 `docs/demo.json`

시간별 동작 목록입니다. 두 트랙 모두 이 각본을 재생할 수 있습니다. 같은 입력에 대한 결과를 비교하거나 시연 영상을 만들 때 씁니다.

- Python: `CG_DEMO=../docs/demo.json uv run main.py` (Windows PowerShell은 `$env:CG_DEMO="../docs/demo.json"; uv run main.py`). `CG_REC=demo.mp4`를 더하면 ffmpeg로 영상을 저장합니다.
- three.js: http://localhost:8000/web/?demo=../docs/demo.json

### 6. 확장 아이디어 (수업 내용과 연결)

| 주제 | 해 볼 만한 것 |
|---|---|
| 텍스처 (W99 Texture Mapping) | `assets/textures`의 PBR 세트로 바닥에 albedo, normal, roughness 입히기. tangent space normal map 직접 구현 |
| 조명과 재질 (W12) | 낮과 밤 전환, 가로등 point light 여러 개, HDRI 바꾸기, cascaded shadow map |
| 가시성과 BVH (W10, W11) | AABB로 view frustum culling, 마우스 클릭 picking(ray와 AABB 교차), BVH로 가속 |
| 게임 패턴 (W13) | 강아지 여러 마리, 쓰다듬기(근접 트리거), 겁 많은 고양이(같은 상태 기계로 반대 행동), 꽃 모으기와 점수, 저장과 불러오기 |
| CSG와 SDF (W14) | SDF로 만든 오브젝트를 장면에 섞기, 레이마칭 하늘이나 물 |
| 애니메이션 | 발이 땅에 맞는 걸음(속도와 동작 재생 속도 맞추기), 점프와 중력, 자동차 운전(`drive` 동작, 바퀴 노드 회전) |
| 충돌과 길 찾기 | 회전된 물체의 OBB 충돌, 공과 캐릭터의 충돌, 클릭 이동에 A* 길 찾기(지금은 직선으로 가다 막히면 멈춤) |
| 소리 | 배경 소리(새, 바람, 차 소리)를 구역별로, 강아지 발소리, 소리가 벽에 가려지면 작아지기(ray로 가림 검사), 도플러 효과 |
| 미니맵 | 카메라 방향으로 돌아가는 지도, 원형 마스크, 확대와 축소, 지나간 길 표시, 안개 낀 미탐험 지역 |
| 선택 | AABB 대신 삼각형 단위 ray 교차(정확한 picking), 선택한 물체 드래그로 옮기기, 장면 편집기 |

### 7. 알아 둘 점

- **Python 트랙 성능:** 물체가 아주 많아지면 Python의 draw call 비용이 커집니다. 같은 모델을 많이 쓰면 instancing(`glDrawElementsInstanced`)을 해 보세요. GL 오류를 추적할 때는 `main.py` 위쪽의 `OpenGL.ERROR_CHECKING`을 `True`로 바꾸세요(대신 느려집니다).
- **Python 트랙 재질:** base color만 씁니다. normal, roughness 맵은 확장 과제로 남겨 두었습니다.
- **three.js 트랙:** 같은 skinned 캐릭터를 여러 번 배치할 때는 `SkeletonUtils.clone`을 써야 합니다(예제 `place()`가 이미 그렇게 합니다).
- **에셋 라이선스:** `ASSETS.md`를 보세요. 코드로 만든 던지기 소리 두 개(earshot, MIT)를 빼면 모두 CC0입니다.
