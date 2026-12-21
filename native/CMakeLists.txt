# Livery's native geometry add-on: Manifold's 2D part (CrossSection) and the
# Clipper2 library it is built on, for the Electron app and the tests.
# Built by cmake-js (npm run native). Every library is fetched from its source
# at a fixed version and linked in, so the add-on needs nothing else installed.
# The same Manifold version as SlotForge Foundry's and Anvil's engines.
cmake_minimum_required(VERSION 3.24)
project(livery_native VERSION 0.1.0 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)
# Windows: the C++ runtime linked in, so no separate runtime install is needed.
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)

include(FetchContent)

# Manifold 3.5.5 with its 2D part. 2D work is small, so it runs on one core:
# no parallel backend (oneTBB) is needed.
set(MANIFOLD_PAR OFF CACHE BOOL "" FORCE)
set(MANIFOLD_CROSS_SECTION ON CACHE BOOL "" FORCE)
set(MANIFOLD_TEST OFF CACHE BOOL "" FORCE)
set(MANIFOLD_CBIND OFF CACHE BOOL "" FORCE)
set(MANIFOLD_PYBIND OFF CACHE BOOL "" FORCE)
set(MANIFOLD_JSBIND OFF CACHE BOOL "" FORCE)
set(MANIFOLD_EXPORT OFF CACHE BOOL "" FORCE)
set(MANIFOLD_DOWNLOADS ON CACHE BOOL "" FORCE)
FetchContent_Declare(
  manifold
  GIT_REPOSITORY https://github.com/elalish/manifold.git
  GIT_TAG v3.5.5
  GIT_SHALLOW TRUE
)
FetchContent_MakeAvailable(manifold)

# node-addon-api's C++ headers, from the project's node_modules.
execute_process(
  COMMAND node -p "require('node-addon-api').include.replace(/\"/g, '')"
  WORKING_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR}/..
  OUTPUT_VARIABLE NODE_ADDON_API_DIR
  OUTPUT_STRIP_TRAILING_WHITESPACE
)
add_library(${PROJECT_NAME} SHARED src/addon.cc ${CMAKE_JS_SRC})
set_target_properties(${PROJECT_NAME} PROPERTIES PREFIX "" SUFFIX ".node" OUTPUT_NAME "livery_native")
target_include_directories(${PROJECT_NAME} PRIVATE ${CMAKE_JS_INC} ${NODE_ADDON_API_DIR})
target_compile_definitions(${PROJECT_NAME} PRIVATE NAPI_VERSION=9 NODE_ADDON_API_DISABLE_DEPRECATED NAPI_CPP_EXCEPTIONS)
target_link_libraries(${PROJECT_NAME} PRIVATE manifold::manifold ${CMAKE_JS_LIB})
# Clipper2 itself, for strokes along open lines (CrossSection only offsets closed shapes).
if(TARGET Clipper2)
  target_link_libraries(${PROJECT_NAME} PRIVATE Clipper2)
elseif(TARGET Clipper2::Clipper2)
  target_link_libraries(${PROJECT_NAME} PRIVATE Clipper2::Clipper2)
endif()
if(MSVC)
  target_compile_options(${PROJECT_NAME} PRIVATE /bigobj /utf-8)
endif()
if(MSVC AND CMAKE_JS_NODELIB_DEF AND CMAKE_JS_NODELIB_TARGET)
  # The import library for node.exe's Node-API, which Electron provides too.
  execute_process(COMMAND ${CMAKE_AR} /def:${CMAKE_JS_NODELIB_DEF} /out:${CMAKE_JS_NODELIB_TARGET} ${CMAKE_STATIC_LINKER_FLAGS})
endif()
