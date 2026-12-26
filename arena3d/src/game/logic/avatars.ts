/**
 * The loaded fighters: 74 avatars chosen from Polygonal Mind's "100Avatars" (CC0), with their moves.
 * Each id is also the name of its model and portrait file.
 */

export type Kind = 'people' | 'beast' | 'food' | 'robot' | 'spirit'

export const KIND_NAMES: Record<Kind, string> = { people: 'Người', beast: 'Thú', food: 'Cây & đồ ăn', robot: 'Máy móc', spirit: 'Quái & ma' }

/** ordinary blows: J jab, O one-two, F front kick, K kick combo, S slide, R rush, T throw, W twin swords */
export type Light = 'J' | 'O' | 'F' | 'K' | 'S' | 'R' | 'T' | 'W'
/** heavy blows: H hook, U uppercut, D drop from the air, Y flying kick, P spin kick, A axe kick, C cleave, X sword dash */
export type Heavy = 'H' | 'U' | 'D' | 'Y' | 'P' | 'A' | 'C' | 'X'
export type Cast = 'bolt' | 'wave' | 'serpent' | 'orb' | 'volley' | 'stars' | 'beam' | 'march'
export type Opener = 'aura' | 'moon' | 'orbit' | 'storm' | 'quake'
export type Rush = 'blink' | 'fists' | 'kicks' | 'juggle' | 'rain' | 'dashes' | 'waves'
export type Ending = 'thunder' | 'meteor' | 'beam' | 'spikes' | 'inferno' | 'serpent' | 'slam'

export interface Recipe {
  light: [Light, Light]
  heavy: [Heavy, Heavy]
  cast: Cast
  /** no two fighters share all three */
  finish: [Opener, Rush, Ending]
}

export interface Avatar {
  id: string
  name: string
  kind: Kind
  color: string
  title: string
  special: string
  finisher: string
  recipe: Recipe
}

type Row = [string, string, Kind, string, string, string, string, string, string, Cast, Opener, Rush, Ending]

const ROWS: Row[] = [
  ['cooltiger', 'Cool Tiger', 'beast', '#fb923c', 'Mãnh Hổ', 'Hổ Trảo Ba', 'Mãnh Hổ Hạ Sơn', 'OK', 'UY', 'wave', 'aura', 'fists', 'slam'],
  ['baosamurai', 'Bao Samurai', 'people', '#f87171', 'Bánh Bao Kiếm Khách', 'Nhất Đao Lưu', 'Bánh Bao Đoạn Nguyệt', 'WF', 'CX', 'wave', 'moon', 'dashes', 'spikes'],
  ['dogoburger', 'Dogo Burger', 'food', '#fbbf24', 'Cún Kẹp Thịt', 'Sốt Phô Mai Đạn', 'Bữa Tiệc Ba Tầng', 'RS', 'HD', 'volley', 'quake', 'juggle', 'slam'],
  ['strawberryprincess', 'Strawberry Princess', 'food', '#fb7185', 'Công Chúa Dâu', 'Mưa Dâu Ngọt', 'Vương Miện Hồng Ân', 'TJ', 'PD', 'stars', 'orbit', 'rain', 'spikes'],
  ['coolbanana', 'Cool Banana', 'food', '#fde047', 'Chuối Ngầu', 'Vỏ Chuối Phi Đao', 'Trượt Vỏ Chuối', 'SJ', 'AH', 'wave', 'aura', 'dashes', 'slam'],
  ['cactusboy', 'Cactus Boy', 'food', '#4ade80', 'Gai Sa Mạc', 'Ngàn Gai Xuyên', 'Sa Mạc Gai Ngục', 'OR', 'HU', 'march', 'quake', 'fists', 'spikes'],
  ['leafboy', 'Leaf Boy', 'people', '#86efac', 'Mầm Xanh', 'Diệp Phi Đao', 'Rừng Già Thức Giấc', 'TK', 'PY', 'wave', 'storm', 'waves', 'spikes'],
  ['piratebot', 'Pirate Bot', 'robot', '#c084fc', 'Hải Tặc Máy', 'Đại Bác Laser', 'Pháo Hạm Toàn Khai', 'WJ', 'XA', 'beam', 'aura', 'dashes', 'beam'],
  ['sportmecha', 'Sport Mecha', 'robot', '#facc15', 'Cơ Giáp Vàng', 'Kim Quyền Đạn', 'Vạn Quyền Kim Giáp', 'OJ', 'UH', 'volley', 'aura', 'blink', 'slam'],
  ['yetidude', 'Yeti Dude', 'spirit', '#bae6fd', 'Người Tuyết', 'Bão Tuyết Cầu', 'Tuyết Lở Vĩnh Hằng', 'RO', 'DH', 'orb', 'storm', 'juggle', 'meteor'],
  ['cutesaurus', 'Cute Saurus', 'beast', '#a3e635', 'Khủng Long Con', 'Hơi Thở Tiền Sử', 'Thiên Thạch Tuyệt Chủng', 'RF', 'HA', 'beam', 'quake', 'rain', 'meteor'],
  ['teddy', 'Teddy', 'beast', '#d97706', 'Gấu Bông Cuồng Nộ', 'Vuốt Gấu Chấn Địa', 'Cái Ôm Tử Thần', 'OR', 'HD', 'march', 'quake', 'fists', 'slam'],
  ['cookieman', 'Cookie Man', 'food', '#f59e0b', 'Bánh Quy Gừng', 'Vụn Bánh Bão Táp', 'Giòn Tan Liên Kích', 'JK', 'PU', 'volley', 'orbit', 'kicks', 'spikes'],
  ['captainlobster', 'Captain Lobster', 'beast', '#ef4444', 'Thuyền Trưởng Càng Đỏ', 'Càng Kẹp Sóng Dữ', 'Đại Hồng Thủy', 'OW', 'CU', 'orb', 'storm', 'dashes', 'meteor'],
  ['weirdcat', 'Weird Cat', 'beast', '#a8a29e', 'Mèo Lữ Khách', 'Miêu Ảnh Trảm', 'Chín Mạng Mèo Hoang', 'SK', 'XY', 'wave', 'moon', 'blink', 'spikes'],
  ['petaldude', 'Petal Dude', 'people', '#f9a8d4', 'Vũ Công Cánh Hoa', 'Hoa Vũ Trảm', 'Vũ Khúc Tàn Hoa', 'KF', 'PY', 'wave', 'storm', 'kicks', 'serpent'],
  ['stonksreporter', 'Stonks Reporter', 'people', '#34d399', 'Phóng Viên Chứng Khoán', 'Mũi Tên Tăng Giá', 'Đỉnh Cao Thị Trường', 'TO', 'UA', 'bolt', 'orbit', 'juggle', 'beam'],
  ['jenny', 'Jenny', 'people', '#67e8f9', 'Đầu Cá Thời Thượng', 'Thủy Tiễn', 'Xoáy Nước Vực Sâu', 'JF', 'PA', 'serpent', 'storm', 'waves', 'serpent'],
  ['snailkid', 'Snail Kid', 'beast', '#c4b5fd', 'Ốc Sên Thần Tốc', 'Vỏ Ốc Xoáy', 'Chậm Mà Chắc', 'SR', 'DH', 'orb', 'orbit', 'fists', 'meteor'],
  ['snakebot', 'Snake Bot', 'robot', '#94a3b8', 'Xà Cơ Giới', 'Cáp Điện Xà', 'Đoản Mạch Toàn Thân', 'OS', 'HP', 'serpent', 'aura', 'blink', 'thunder'],
  ['evilpendra', 'Evil Pendra', 'spirit', '#dc2626', 'Nữ Vương Rết', 'Độc Trảo Liên Hoàn', 'Bách Túc Ma Trận', 'KS', 'AX', 'march', 'moon', 'fists', 'serpent'],
  ['beachking', 'Beach King', 'beast', '#38bdf8', 'Vua Bãi Biển', 'Sóng Thần Quyền', 'Thủy Triều Vương Giả', 'RO', 'UD', 'orb', 'aura', 'juggle', 'serpent'],
  ['botbunny', 'Bot Bunny', 'robot', '#60a5fa', 'Thỏ Máy', 'Tên Lửa Cà Rốt', 'Nhảy Vọt Quỹ Đạo', 'KF', 'DY', 'volley', 'aura', 'kicks', 'beam'],
  ['toxicguy', 'Toxic Guy', 'robot', '#a3e635', 'Lò Phản Ứng', 'Khí Độc Phun Trào', 'Quá Tải Hạt Nhân', 'JR', 'HC', 'march', 'quake', 'fists', 'beam'],
  ['juanita', 'Juanita', 'people', '#f472b6', 'Cô Bé Năng Động', 'Cặp Sách Bay', 'Giờ Ra Chơi Bùng Nổ', 'TF', 'PY', 'stars', 'orbit', 'kicks', 'meteor'],
  ['sporttv', 'Sport TV', 'robot', '#22d3ee', 'Đầu Tivi Đường Phố', 'Sóng Nhiễu', 'Mất Tín Hiệu', 'FS', 'XP', 'beam', 'orbit', 'blink', 'beam'],
  ['coolcroissant', 'Cool Croissant', 'food', '#fdba74', 'Bánh Sừng Bò Cơ Bắp', 'Cú Đấm Bơ Thơm', 'Lò Nướng Hỏa Ngục', 'OJ', 'HU', 'volley', 'aura', 'fists', 'inferno'],
  ['goatghost', 'Goat Ghost', 'spirit', '#818cf8', 'Dê Bóng Đêm', 'Hắc Ảnh Cầu', 'Đêm Không Trăng', 'ST', 'PA', 'orb', 'moon', 'blink', 'serpent'],
  ['coolbomb', 'Cool Bomb', 'spirit', '#3b82f6', 'Bom Biết Cười', 'Kíp Nổ Liên Hoàn', 'Đại Nổ Tung Trời', 'RK', 'DU', 'march', 'aura', 'juggle', 'inferno'],
  ['lilteddy', 'Lil Teddy', 'beast', '#fcd34d', 'Gấu Đội Nón', 'Mật Ong Đạn', 'Giấc Ngủ Trưa', 'JS', 'HY', 'stars', 'quake', 'juggle', 'meteor'],
  ['coolcyclops', 'Cool Cyclops', 'spirit', '#2563eb', 'Khổng Lồ Một Mắt', 'Nhãn Quang Xạ', 'Địa Chấn Khổng Lồ', 'OR', 'HA', 'beam', 'quake', 'fists', 'meteor'],
  ['lilram', 'Lil Ram', 'beast', '#f43f5e', 'Cừu Sừng Xoắn', 'Húc Bạt Mạng', 'Vạn Cừu Dẫm Đạp', 'RS', 'UD', 'march', 'quake', 'dashes', 'slam'],
  ['mushroomfairy', 'Mushroom Fairy', 'food', '#5eead4', 'Tiên Nấm', 'Bào Tử Mê Hồn', 'Khu Rừng Nấm Độc', 'TS', 'PD', 'stars', 'storm', 'rain', 'spikes'],
  ['two-tails', 'Two Tails', 'beast', '#f97316', 'Miêu Thần Hai Đuôi', 'Hồ Hỏa', 'Chiêu Tài Diệt Ác', 'KT', 'YP', 'stars', 'orbit', 'blink', 'inferno'],
  ['coolsnake', 'Cool Snake', 'beast', '#ea580c', 'Rắn Cao Bồi', 'Nọc Độc Phóng', 'Đấu Súng Giữa Trưa', 'TO', 'XA', 'serpent', 'aura', 'rain', 'serpent'],
  ['agnes', 'Agnes', 'spirit', '#e2e8f0', 'Xương Lười', 'Xương Trắng Trận', 'Giờ Phán Xét', 'ST', 'DC', 'volley', 'moon', 'rain', 'beam'],
  ['crowley', 'Crowley', 'beast', '#eab308', 'Áo Mưa Vàng', 'Giọt Mưa Sắc', 'Cơn Giông Bất Chợt', 'SF', 'XY', 'bolt', 'storm', 'blink', 'thunder'],
  ['buffedwolf', 'Buffed Wolf', 'beast', '#64748b', 'Sói Lực Sĩ', 'Nanh Sói Phong', 'Huyết Nguyệt Cuồng Lang', 'OF', 'UH', 'wave', 'moon', 'fists', 'slam'],
  ['cyberpal', 'Cyber Pal', 'robot', '#4ade80', 'Game Thủ Cơ Khí', 'Combo Phím Tắt', 'Game Over', 'JK', 'PY', 'bolt', 'orbit', 'blink', 'slam'],
  ['frogenjoyer', 'Frog Enjoyer', 'people', '#84cc16', 'Mũ Ếch', 'Ếch Nhảy Liên Hoàn', 'Mưa Ếch Đầu Mùa', 'SK', 'DP', 'orb', 'storm', 'juggle', 'slam'],
  ['coolsushi', 'Cool Sushi', 'food', '#fca5a5', 'Cuộn Cơm Ninja', 'Đũa Thần Phi Tiêu', 'Wasabi Tận Thế', 'TW', 'XY', 'volley', 'aura', 'dashes', 'inferno'],
  ['cosmicbot', 'Cosmic Bot', 'robot', '#8b5cf6', 'Vệ Binh Vũ Trụ', 'Tia Sao Băng', 'Hố Đen Thu Nhỏ', 'FT', 'YD', 'beam', 'orbit', 'rain', 'beam'],
  ['jokerdude', 'Joker Dude', 'people', '#f87171', 'Gã Hề Trượt Ván', 'Bài Ma Thuật', 'Màn Diễn Cuối', 'TK', 'PY', 'stars', 'moon', 'kicks', 'inferno'],
  ['coolradish', 'Cool Radish', 'food', '#bbf7d0', 'Củ Cải Trắng', 'Củ Cải Tên Lửa', 'Nhổ Cải Lên Trời', 'RJ', 'UA', 'march', 'quake', 'juggle', 'spikes'],
  ['rippedjimbo', 'Ripped Jimbo', 'spirit', '#d946ef', 'Ba Mắt Lực Điền', 'Tam Nhãn Ba', 'Ý Chí Ba Mắt', 'OR', 'UH', 'beam', 'aura', 'juggle', 'thunder'],
  ['bruno', 'Bruno', 'people', '#f59e0b', 'Đấu Sĩ Đường Phố', 'Thiết Quyền Ba', 'Trăm Quyền Đường Phố', 'OF', 'HU', 'wave', 'quake', 'fists', 'thunder'],
  ['cursedamy', 'Cursed Amy', 'people', '#f0abfc', 'Phi Hành Gia Bị Nguyền', 'Vòng Nguyền Rủa', 'Quỹ Đạo Nguyền', 'TF', 'PD', 'orb', 'orbit', 'waves', 'meteor'],
  ['kiba', 'Kiba', 'beast', '#fde68a', 'Chó Võ Sư', 'Thiên Cẩu Cước', 'Liên Hoàn Vô Ảnh Cước', 'KF', 'YP', 'wave', 'aura', 'kicks', 'thunder'],
  ['stitchwitch', 'Stitch Witch', 'spirit', '#2dd4bf', 'Phù Thủy Kim Chỉ', 'Kim Khâu Vạn Tiễn', 'Khâu Chặt Định Mệnh', 'TS', 'DP', 'volley', 'moon', 'rain', 'serpent'],
  ['drakethetrader', 'Drake The Trader', 'beast', '#22c55e', 'Rồng Buôn Lậu', 'Long Tức', 'Phá Sản Toàn Tập', 'OJ', 'AC', 'serpent', 'aura', 'fists', 'serpent'],
  ['nutbot', 'Nut Bot', 'robot', '#a78bfa', 'Mèo Máy Tím', 'Đinh Ốc Đạn', 'Chế Độ Hủy Diệt', 'RT', 'HD', 'volley', 'orbit', 'dashes', 'beam'],
  ['lordpiggington', 'Lord Piggington', 'beast', '#fb7185', 'Bá Tước Heo', 'Gậy Quý Tộc', 'Yến Tiệc Hoàng Gia', 'JR', 'HA', 'orb', 'quake', 'rain', 'slam'],
  ['fireeye', 'Fire Eye', 'spirit', '#f97316', 'Hỏa Nhãn', 'Liệt Diệm Xà', 'Thiên Nhãn Phần Thế', 'OK', 'PU', 'serpent', 'storm', 'blink', 'inferno'],
  ['bluepixie', 'Blue Pixie', 'beast', '#7dd3fc', 'Tinh Linh Băng', 'Băng Trùy Trận', 'Kỷ Băng Hà', 'KS', 'YD', 'march', 'storm', 'kicks', 'spikes'],
  ['megaangel', 'Mega Angel', 'spirit', '#e0f2fe', 'Đại Thiên Thần', 'Thánh Quang Tiễn', 'Phán Quyết Thiên Đường', 'TJ', 'DY', 'beam', 'orbit', 'waves', 'thunder'],
  ['alienteen', 'Alien Teen', 'people', '#06b6d4', 'Cậu Teen Ngoài Hành Tinh', 'Sóng Não', 'Bắt Cóc Lên Đĩa Bay', 'FK', 'PA', 'stars', 'orbit', 'juggle', 'thunder'],
  ['ajomajo', 'Ajo Majo', 'beast', '#f9a8d4', 'Kỳ Giông Hồng', 'Bong Bóng Nước', 'Thủy Cung Nổi Giận', 'SJ', 'HP', 'orb', 'storm', 'waves', 'meteor'],
  ['meganthefox', 'Megan The Fox', 'beast', '#fdba74', 'Cáo Phi Công', 'Hồ Ly Đạn', 'Phi Đội Cáo Lửa', 'KO', 'YA', 'volley', 'aura', 'kicks', 'inferno'],
  ['vladi', 'Vladi', 'people', '#c084fc', 'Áo Ấm Tím', 'Gió Mùa Đông Bắc', 'Đóng Băng Sân Đấu', 'RS', 'UD', 'march', 'storm', 'rain', 'slam'],
  ['ghostpumpking', 'Ghost Pumpking', 'spirit', '#fb923c', 'Vua Bí Ngô', 'Đèn Ma Trơi', 'Đêm Hội Ma Quái', 'ST', 'PD', 'stars', 'moon', 'waves', 'inferno'],
  ['paco', 'Paco', 'people', '#facc15', 'Nhạc Sĩ Mũ Rộng', 'Giai Điệu Chói Tai', 'Bản Nhạc Cuối Cùng', 'RK', 'HY', 'wave', 'orbit', 'fists', 'serpent'],
  ['cutemoth', 'Cute Moth', 'beast', '#f5d0fe', 'Bướm Đêm Bông', 'Phấn Cánh Mộng', 'Vũ Điệu Ánh Trăng', 'TS', 'DP', 'stars', 'moon', 'juggle', 'beam'],
  ['catmoth', 'Cat Moth', 'beast', '#fcd34d', 'Mèo Cánh Bướm', 'Vỗ Cánh Cuồng Phong', 'Lốc Xoáy Mèo Ngài', 'KT', 'YD', 'wave', 'storm', 'rain', 'serpent'],
  ['urbantv', 'Urban TV', 'robot', '#f59e0b', 'Đầu Tivi Cổ', 'Chuyển Kênh', 'Phát Sóng Trực Tiếp', 'JF', 'HX', 'bolt', 'aura', 'blink', 'beam'],
  ['cooltiki', 'Cool Tiki', 'spirit', '#14b8a6', 'Mặt Nạ Bộ Lạc', 'Trống Tế Thần', 'Núi Lửa Thức Tỉnh', 'RO', 'AD', 'march', 'quake', 'kicks', 'inferno'],
  ['ladyfawn', 'Lady Fawn', 'beast', '#fda4af', 'Quý Cô Hươu', 'Kiếm Vũ Rừng Xanh', 'Điệu Nhảy Đoạn Tuyệt', 'WK', 'CP', 'wave', 'storm', 'dashes', 'thunder'],
  ['cateye', 'Cat Eye', 'beast', '#fb7185', 'Mèo Một Mắt', 'Mắt Mèo Xạ', 'Thôi Miên Vĩnh Viễn', 'SF', 'PY', 'beam', 'moon', 'juggle', 'meteor'],
  ['possumenjoyer', 'Possum Enjoyer', 'beast', '#a1a1aa', 'Mũ Chuột Túi', 'Giả Chết Phản Công', 'Đêm Lục Thùng Rác', 'SJ', 'HY', 'orb', 'quake', 'blink', 'slam'],
  ['mrsquirrel', 'Mr Squirrel', 'beast', '#d97706', 'Ông Sóc', 'Mưa Hạt Dẻ', 'Kho Dự Trữ Mùa Đông', 'TK', 'PD', 'volley', 'quake', 'rain', 'spikes'],
  ['badbot', 'Bad Bot', 'robot', '#ef4444', 'Sát Thủ Máy', 'Lưỡi Laser', 'Xóa Sổ Dữ Liệu', 'WO', 'XC', 'beam', 'moon', 'dashes', 'beam'],
  ['lilshark', 'Lil Shark', 'beast', '#38bdf8', 'Cá Mập Con', 'Hàm Cá Mập', 'Vòng Săn Đại Dương', 'RF', 'UA', 'serpent', 'storm', 'juggle', 'spikes'],
  ['dreamfighter', 'Dream Fighter', 'people', '#a78bfa', 'Võ Sĩ Mộng Du', 'Mộng Quyền', 'Giấc Mơ Không Lối Thoát', 'OK', 'UY', 'orb', 'moon', 'fists', 'thunder'],
  ['coolpineapple', 'Cool Pineapple', 'food', '#fde047', 'Dứa Kính Râm', 'Mắt Dứa Đạn', 'Tiệc Hè Nhiệt Đới', 'KR', 'PA', 'volley', 'orbit', 'kicks', 'slam'],
  ['chester', 'Chester', 'beast', '#60a5fa', 'Thỏ Pháp Sư', 'Đũa Phép Tinh Tú', 'Ảo Thuật Biến Mất', 'TJ', 'DY', 'stars', 'orbit', 'blink', 'meteor'],
]

export const AVATARS: Avatar[] = ROWS.map(([id, name, kind, color, title, special, finisher, light, heavy, cast, opener, rush, ending]) => ({
  id,
  name,
  kind,
  color,
  title,
  special,
  finisher,
  recipe: { light: [...light] as [Light, Light], heavy: [...heavy] as [Heavy, Heavy], cast, finish: [opener, rush, ending] },
}))
